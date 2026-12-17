import {escapeHTML} from './macro-cast.js';

const retained = r => r.active !== false && !r.discarded;
const natural = roll => roll.dice.find(d => d.faces === 20)?.results.find(retained)?.result;

// Foundry 14 stores this on the instance as _evaluated and serializes it as evaluated.
// A total of zero is possible both before and after evaluation.
export const isRollEvaluated = roll => (roll?._evaluated ?? roll?.evaluated) === true;

// ChatMessage takes ownership of its source. Its ArrayField replaces Rolls with JSON in place.
export function chatRollData({speaker, privacy}, rolls) {
    return {speaker:{...speaker}, ...privacy, whisper:[...privacy.whisper], rolls:[...rolls]};
}

function tooltip(roll) {
    const dice = [...roll.dice];
    const values = die => die.results.map(r => retained(r) ? escapeHTML(r.result)
        : '<s>'+escapeHTML(r.result)+'</s>').join(' | ');
    let cursor = 0, html = '';
    for (const match of roll.formula.matchAll(/\b\d*d(\d+)(?:[a-z]+(?:[<>=]+\d+|\d+)?)*/gi)) {
        const index = dice.findIndex(d => d.faces === Number(match[1]));
        if (index < 0) continue;
        const die = dice.splice(index, 1)[0];
        const end = match.index + match[0].length;
        html += escapeHTML(roll.formula.slice(cursor, end)) + '(' + values(die) + ')';
        cursor = end;
    }
    html += escapeHTML(roll.formula.slice(cursor));
    for (const die of dice) html += ' d'+escapeHTML(die.faces)+'('+values(die)+')';
    return html + ' = <b>' + escapeHTML(roll.total) + '</b>';
}

function attackData({actor, activity, item, abilities}, {ability=abilities[0], bonus, attackType='rsak'} = {}) {
    const critical = activity?.criticalThreshold ?? actor?.flags?.dnd5e?.spellCriticalThreshold ?? 20;
    if (bonus != null && String(bonus).trim()) {
        if (!Number.isSafeInteger(Number(bonus))) return null;
        return {parts:[String(Number(bonus))], data:{}, options:{criticalSuccess:critical}};
    }
    if (!actor) return null;
    try {
        const bound = activity?.getAttackData?.({ability});
        if (!bound && !actor.system.abilities?.[ability]) return null;
        const actionType = activity?.getActionType?.() ?? attackType;
        const data = bound?.data ?? {...actor.getRollData(), mod:actor.system.abilities[ability].mod,
            roll:{type:'attack', ability, actionType}};
        const fields = game.dnd5e.dataModels.shared.D20RollModificationField;
        const options = fields.combineFields(actor.system,
            [`abilities.${ability}.attack.roll`, 'rolls.attack', 'rolls.attack.'+actionType],
            {rules:{category:'attack', actor, item:item ?? undefined, rollData:data}});
        let parts = bound?.parts;
        if (!parts) {
            const prof = actor.system.attributes?.prof;
            const term = typeof prof === 'object' ? prof?.term : prof;
            if (term == null || !Number.isFinite(data.mod)) return null;
            parts = [data.mod, term, options.bonus].filter(v => v != null && v !== '').map(String);
            actor.addConditionRollReduction?.(parts, data);
        }
        return {parts, data, options:{...options, criticalSuccess:critical,
            elvenAccuracy:!!actor.getFlag?.('dnd5e','elvenAccuracy') && ['dex','int','wis','cha'].includes(ability),
            halflingLucky:!!actor.getFlag?.('dnd5e','halflingLucky')}};
    } catch (error) {
        console.warn('Fantik | Невідомий бонус атаки', error);
        return null;
    }
}

function attack(info, mode='auto') {
    const options = {...info.options, criticalFailure:1};
    if (mode !== 'auto') {
        options.advantage = mode === 'adv';
        options.disadvantage = mode === 'dis';
        delete options.advantageMode;
    }
    return new CONFIG.Dice.D20Roll(['1d20', ...info.parts].join(' + '), info.data, options);
}

function damage(formula, {type, data={}, critical=false, bonusDamage='', properties=['mgc']} = {}) {
    return new CONFIG.Dice.DamageRoll(formula, data, {type, properties, isCritical:critical, critical:{
        multiplyNumeric:game.settings.get('dnd5e','criticalDamageModifiers'),
        powerfulCritical:game.settings.get('dnd5e','criticalDamageMaxDice'), bonusDamage
    }});
}

// DSN reads each term, including when one display roll combines attack and damage.
// Only copy cosmetic fields. Never replace the roll's type, modifiers or results.
export function styleDice(roll, appearance) {
    if (!appearance) return roll;
    const fields = ['foreground','background','outline','edge','texture','material','system'];
    const overrides = typeof appearance === 'string' ? {colorset:appearance} : Object.fromEntries(
        fields.filter(k => typeof appearance[k] === 'string').map(k => [k,appearance[k]]));
    for (const die of roll.dice) {
        const options = {...die.options};
        if (overrides.colorset) options.colorset = overrides.colorset;
        else options.appearance = {...options.appearance, ...overrides};
        die.options = options;
    }
    return roll;
}

// Probe with real evaluated dice. DSN rejects a probe with an empty rolls array.
function isInteractive(rolls, context) {
    const {privacy} = context;
    const dsn = game.dice3d;
    if (privacy.blind || privacy.whisper.length || !game.modules.get('dice-so-nice')?.active
        || !dsn?.pendingThrows?.shouldStampInteractive || !rolls.some(r => r.dice.length)) return false;
    try {
        return !!dsn.pendingThrows.shouldStampInteractive(new ChatMessage(chatRollData(context, rolls)));
    } catch (error) {
        console.warn('Fantik | Dice So Nice', error);
        return false;
    }
}

// One pending message holds a complete phase. Only the resolved documents determine critical damage.
async function interactive(rolls, context, temporary) {
    const id = foundry.utils.randomID();
    let signal, deleted = false;
    const done = new Promise(resolve => { signal = resolve; });
    const complete = Hooks.on('diceSoNiceRollComplete', key => { if (key === id) signal(); });
    const removed = Hooks.on('deleteChatMessage', msg => { if (msg.id === id) { deleted = true; signal(); } });
    try {
        const message = await ChatMessage.create({_id:id, ...chatRollData(context, rolls),
            content:'<p>'+escapeHTML(context.name)+'</p>'}, {keepId:true});
        if (!message) throw new Error('Не вдалося створити інтерактивний кидок.');
        if (message.getFlag('dice-so-nice','interactiveThrow')?.state === 'pending'
            || game.dice3d.pendingThrows.isPending?.(id)) await done;
        if (deleted) throw new Error('Інтерактивний кидок видалено.');
        const final = game.messages.get(id)?.rolls ?? message.rolls;
        if (final.length !== rolls.length || final.some(r => !isRollEvaluated(r) || !Array.isArray(r.dice))) {
            throw new Error('Неповна серія кидків.');
        }
        temporary?.push(message);
        return final;
    } finally {
        Hooks.off('diceSoNiceRollComplete', complete);
        Hooks.off('deleteChatMessage', removed);
    }
}

// DSN 6.4 may resolve showForRoll before the animation starts when chat is displayed immediately.
async function waitQueue(queue) {
    if (!queue?.idle) return;
    const deadline = Date.now() + 30000;
    while (queue.nextAnimation?._items?.length || queue.nextAnimation?._isProcessing || queue.hiddenAnimationQueue?.length) {
        if (Date.now() > deadline) throw new Error('Dice So Nice не завершив показ.');
        await new Promise(resolve => setTimeout(resolve, 32));
    }
    await queue.idle();
}

// Build display-only waves from evaluated terms. Keep each original D20Roll/DamageRoll intact for the GM.
function* batches(rolls, cap, skip=0) {
    const dice = rolls.flatMap(r => r.dice);
    const total = dice.reduce((n,d) => n+d.results.length, 0);
    if (total <= skip) return;
    if (!skip && rolls.length === 1 && total <= cap) {
        yield rolls[0];
        return;
    }
    const {RollTerm} = foundry.dice.terms;
    let terms = [], used = 0;
    for (const die of dice) {
        let i = Math.min(skip, die.results.length);
        skip -= i;
        while (i < die.results.length) {
            const results = die.results.slice(i, i+cap-used).map(r => ({...r, hidden:false}));
            if (terms.length) terms.push(RollTerm.fromData({class:'OperatorTerm', operator:'+', evaluated:true}));
            const data = die.toJSON();
            terms.push(RollTerm.fromData({...data, options:{...data.options}, number:results.length, results, evaluated:true}));
            used += results.length;
            i += results.length;
            if (used === cap) {
                yield Roll.fromTerms(terms);
                terms = [];
                used = 0;
            }
        }
    }
    if (used) yield Roll.fromTerms(terms);
}

/** Evaluate each input once. Only the animation is combined, never the roll history. */
async function resolveBatch(input, context, {temporary, pending, appearance} = {}) {
    let rolls = [];
    for (const roll of input) rolls.push(styleDice(isRollEvaluated(roll) ? roll : await roll.evaluate(), appearance));
    const dsn = game.dice3d;
    if (!game.modules.get('dice-so-nice')?.active || !dsn?.showForRoll || !rolls.some(r => r.dice.length)
        || dsn.isEnabled?.() === false) return rolls;
    const {blind, whisper} = context.privacy;
    const viewers = !blind && !whisper.length ? null :
        [...new Set([...whisper.map(u => u.id ?? u), ...(!blind ? [game.user.id] : [])])];
    if (viewers?.length === 0) return rolls;
    const hidden = viewers && !viewers.includes(game.user.id);
    const physical = !viewers && (pending ?? isInteractive(rolls, context));
    if (physical) rolls = await interactive(rolls, context, temporary);
    try {
        const limit = Number(game.settings.get('dice-so-nice','maxDiceNumber'));
        // DSN 6.4.6 stops before the result numbered maxDiceNumber.
        const cap = Number.isFinite(limit) && limit > 1 ? Math.floor(limit)-1 : 99;
        // Interactive dice already shown by DSN must never be replayed. Its cap applies per bucket.
        const groups = physical ? (dsn.pipeline?._buildRollList?.(rolls) ?? rolls).map(r => [r]) : [rolls];
        for (const group of groups) {
            for (const batch of batches(group, cap, physical ? cap : 0)) {
                await dsn.showForRoll(batch, game.user, true, viewers, !!hidden, null, context.speaker);
                if (!hidden) await waitQueue(dsn.queue);
            }
        }
    } catch (error) {
        console.warn('Fantik | Dice So Nice', error);
        ui.notifications.warn('3D-кубики недоступні. Кидки збережено.');
    }
    return rolls;
}

async function resolve(roll, context, options) {
    return (await resolveBatch([roll], context, options))[0];
}

export const dice = Object.freeze({version:1, attackData, attack, damage, resolve, resolveBatch, isInteractive, tooltip, natural});
