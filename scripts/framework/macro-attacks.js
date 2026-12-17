import {MODULE_ID} from './constants.js';
import {cast, escapeHTML} from './macro-cast.js';
import {chatRollData, dice, styleDice} from './macro-dice.js';
import {targeting} from './macro-queue.js';

const running = new Set();

function anchor(roll, color='#f0ede7', iconName) {
    const faces = roll.dice[0]?.faces;
    const auto = [4,6,8,10,12,20].includes(faces) && roll.dice.every(d => d.faces === faces) ? 'dice-d'+faces : 'dice';
    const icon = typeof iconName === 'string' && /^[a-z0-9-]+$/.test(iconName) ? iconName : auto;
    const link = roll.toAnchor({classes:['inline-dsn-hidden'], dataset:{tooltipHtml:dice.tooltip(roll)}, attrs:{
        style:'color:'+color, 'aria-label':roll.formula+' = '+roll.total
    }});
    link.innerHTML = (iconName === false ? '' : `<i class="fas fa-${icon}"></i>`) + escapeHTML(roll.total);
    return link.outerHTML;
}

function animateVolley(animate, context, choice, damageType) {
    const {token, privacy} = context;
    if (!choice.animate || typeof animate !== 'function' || !token || privacy.blind || privacy.whisper.length
        || !choice.assignments.length || !globalThis.canvas?.ready
        || globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return;
    const sceneId = canvas.scene?.id;
    if (!sceneId || token.document?.parent?.id !== sceneId
        || choice.assignments.some(({target}) => canvas.tokens.get(target.id) !== target || !target.isVisible)) return;
    // Presentation only. The optional effect must never hold a paid cast open.
    void Promise.resolve().then(() => animate({context, origin:token, sceneId, level:choice.level, damageType,
        assignments:choice.assignments.map(a => ({...a}))}))
        .catch(error => console.warn('Fantik | Анімація недоступна', error));
}

// Keep the cast in firing order. Every message owns a separate, locally indexed roll list.
function groupByTarget(rows, rolls) {
    const groups = new Map();
    for (const row of rows) {
        const key = row.target?.token;
        if (!groups.has(key)) groups.set(key, {rows:[], rolls:[]});
        const group = groups.get(key);
        const local = {...row, attackRoll:group.rolls.push(rolls[row.attackRoll]) - 1};
        if (row.damageRoll != null) local.damageRoll = group.rolls.push(rolls[row.damageRoll]) - 1;
        group.rows.push(local);
    }
    return groups.size ? [...groups.values()] : [{rows:[], rolls:[]}];
}

async function card(context, choice, damageType, {rows, rolls}, multi, {renderCard, buttons, diceStyle}) {
    const title = escapeHTML(context.name);
    const label = CONFIG.DND5E.damageTypes[damageType]?.label ?? damageType;
    const type = game.i18n?.localize?.(label) ?? label;
    const level = choice.level ? choice.level+' рів. · ' : '';
    const attacks = rows.filter(r => r.damageRoll != null);
    const name = escapeHTML(rows[0]?.target?.name ?? 'Без цілі');
    const lines = rows.map(({target, id, number, attackRoll, damageRoll}) => {
        const attack = rolls[attackRoll], damage = rolls[damageRoll];
        const natural = dice.natural(attack);
        const color = natural === 1 ? '#ff8888' : damage?.isCritical || attack.isCritical ? '#85e6a7' : diceStyle.attack?.color;
        return `<div class="fantik-row" data-fantik-entry="${id}">
            <span>${multi ? '#'+number : name}</span>
            ${anchor(attack,color,diceStyle.attack?.icon)}${damage ? anchor(damage,diceStyle.damage?.color ?? '#95e4d8',diceStyle.damage?.icon) : ''}</div>
            ${buttons.length && target && !multi ? `<div data-fantik-hit="${id}"></div>` : ''}`;
    }).join('');
    const body = multi ? `<div class="fantik-target"><div class="fantik-target-name">${name}</div>${lines}</div>` : lines;
    const header = `<header>${title}<small>${level}${escapeHTML(type)}</small></header>`;
    let html = header + body;
    if (typeof renderCard === 'function') {
        try {
            const custom = await renderCard({context, level:choice.level, damageType, cardOnly:choice.cardOnly,
                rows:rows.map(r => ({...r, target:r.target && {...r.target}})), rolls:[...rolls],
                header, body, anchor, escapeHTML});
            if (typeof custom !== 'string' || !custom.trim()) throw new Error('Порожня картка.');
            const template = document.createElement('template');
            template.innerHTML = custom;
            const slots = [...template.content.querySelectorAll('[data-fantik-entry]')];
            if (rows.some(r => slots.filter(s => s.dataset.fantikEntry === r.id).length !== 1)) {
                throw new Error('Для кожної атаки потрібен один data-fantik-entry.');
            }
            html = template.innerHTML;
        } catch (error) { console.warn('Fantik | Використано стандартну картку', error); }
    }
    return {
        ...chatRollData(context, rolls),
        content:`<section class="fantik-spell-card fantik-chain">
            ${html}${buttons.length && attacks.some(a => a.target) ? '<div data-fantik-chain-controls></div>' : ''}</section>`,
        flags:{[MODULE_ID]:{spellCard:{version:3, multi, buttons:[...buttons], attacks, active:attacks[0]?.id}},
            'dice-so-nice':{skip:true}}
    };
}

/** One independent d20 and one typed DamageRoll per assignment. No hit decision or HP writes. */
async function sequence(options = {}) {
    const {name='Закляття', damageType, damage, signal} = options;
    if (!damage || !Object.hasOwn(CONFIG.DND5E.damageTypes, damageType)) throw new Error('Вкажи формулу і тип шкоди.');
    const {buttons=['damage'], diceStyle={}} = options;
    if (!Array.isArray(buttons) || buttons.some(k => !['damage','healing'].includes(k))) {
        throw new TypeError('buttons має бути масивом дій damage або healing.');
    }
    const display = {renderCard:options.renderCard, buttons:[...new Set(buttons)], diceStyle:diceStyle ?? {}};
    if (signal?.aborted || running.has(name)) return null;
    running.add(name);
    try {
        const context = await cast.resolve(options);
        if (!context || signal?.aborted) return null;
        const choice = await targeting.queue(context, options);
        if (!choice || signal?.aborted) return null;
        // Snapshot all identities before the first await. A later deletion must not redirect damage.
        const plan = choice.assignments.map(({target, mode}) => ({mode,
            target:{token:target.document.uuid, actor:target.actor.uuid, name:target.name}}));
        if (!plan.length && !choice.cardOnly) {
            for (let i=0; i<choice.count; i++) plan.push({mode:choice.mode, target:null});
        }
        const rolls = [], rows = [], temporary = [];
        const attackRolls = [], damageRolls = [];
        function recordRows() {
            for (const [i, attack] of attackRolls.entries()) {
                const row = {id:'r'+i, number:i+1, target:plan[i].target, attackRoll:rolls.length};
                rolls.push(attack);
                if (damageRolls[i]) {
                    row.damageRoll = rolls.length;
                    rolls.push(damageRolls[i]);
                }
                rows.push(row);
            }
        }
        const data = plan.length ? {...context.actor?.getRollData?.(), castLevel:choice.level} : {};
        const makeDamage = critical => dice.damage(choice.formula, {type:damageType, data, critical,
            bonusDamage:context.activity?.damage?.critical?.bonus ?? ''});
        // Validate both constructors before any write. Neither evaluates a die.
        const pendingAttacks = plan.map(({mode}) => dice.attack(choice.attack, mode));
        if (plan.length) makeDamage(false);
        const resources = choice.consume ? await cast.consume(context, choice.slotKey) : 'none';
        if (resources === 'cancelled') return null;
        animateVolley(options.animate, context, choice, damageType);
        try {
            // A standard volley has one animation barrier for all d20s and damage dice together.
            // Physical throws need the final attack phase before we can construct critical damage.
            const attacks = [];
            for (const roll of pendingAttacks) attacks.push(styleDice(await roll.evaluate(), display.diceStyle.attack?.dsn));
            const physical = dice.isInteractive(attacks, context);
            attackRolls.push(...(physical ? await dice.resolveBatch(attacks, context, {temporary, pending:true}) : attacks));
            const damages = attackRolls.map(attack => {
                const critical = attack.isCritical ?? (dice.natural(attack) >= choice.attack.options.criticalSuccess);
                return makeDamage(critical);
            });
            const appearance = display.diceStyle.damage?.dsn;
            if (physical) damageRolls.push(...await dice.resolveBatch(damages, context, {temporary, appearance}));
            else for (const roll of damages) damageRolls.push(styleDice(await roll.evaluate(), appearance));
            recordRows();
            if (!physical && rolls.length) await dice.resolveBatch(rolls, context, {pending:false});
        } catch (error) {
            if (!rows.length) recordRows();
            console.error('Fantik | Перервано серію атак', error);
            ui.notifications.warn('Серію перервано. Перевір виконані кидки й ресурси перед повтором.');
        }
        let messages;
        try {
            const multi = rows.length > 1 && !!rows[0].target;
            const cards = [];
            for (const group of groupByTarget(rows, rolls)) {
                cards.push(await card(context, choice, damageType, group, multi, display));
            }
            // Prepare all cards first, then submit one Foundry creation request for the volley.
            messages = cards.length === 1 ? [await ChatMessage.create(cards[0])] : await ChatMessage.create(cards);
            if (messages.length !== cards.length || messages.some(m => !m)) throw new Error('Створено не всі картки.');
        } catch (error) {
            ui.notifications.error('Не вдалося опублікувати всі картки. Перевір чат і ресурси перед повтором.');
            throw error;
        }
        for (const msg of temporary) {
            try { await msg.delete(); } catch (error) { console.warn('Fantik | Проміжний кидок', error); }
        }
        return {message:messages[0], messages, context, level:choice.level, resources, rows, rolls, complete:rows.length === plan.length
            && rows.every(row => row.damageRoll != null)};
    } finally { running.delete(name); }
}

export const attacks = Object.freeze({version:1, sequence});
