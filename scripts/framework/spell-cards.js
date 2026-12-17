import {MODULE_ID} from './constants.js';
import {isRollEvaluated} from './macro-dice.js';
import {registerSocketHandler, emitToOthers} from './sockets.js';

const REQUEST = 'spellCards.woundedRequest';
const RESPONSE = 'spellCards.woundedResponse';
const HITS_REQUEST = 'spellCards.hitsRequest';
const HITS_RESPONSE = 'spellCards.hitsResponse';
const pending = new Map();
const pendingHits = new Map();
const saving = new Set();
const applyingAttacks = new Set();
const togglingHits = new Set();
const ABILITIES = {str:'Сила', dex:'Спритність', con:'Статура', int:'Інтелект', wis:'Мудрість', cha:'Харизма'};
const escapeHTML = value => String(value ?? '').replace(/[&<>"']/g,
    c => ({'&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;'}[c]));

function damageBreakdown(rolls) {
    return rolls.map(roll => '<div style="font:12px/1.5 sans-serif;overflow-wrap:anywhere;">'
        + escapeHTML(roll.formula) + ' = <strong>' + escapeHTML(roll.total) + '</strong>'
        + (roll.options?.type ? ' · ' + escapeHTML(roll.options.type) : '')
        + '<div>' + (roll.dice ?? []).map(die => 'd' + escapeHTML(die.faces) + ': '
            + die.results.map(r => '<span' + (r.discarded || r.active === false ? ' style="text-decoration:line-through;opacity:.65;"' : '')
                + '>' + escapeHTML(r.result) + '</span>').join(' · ')).join(' / ') + '</div></div>').join('');
}

/** Version 2 is spell-independent; keep old Toll the Dead messages usable. */
function cardConfig(message) {
    const config = message.getFlag(MODULE_ID, 'spellCard');
    if (config?.version === 2 || config?.version === 3) return config;
    if (config?.kind !== 'toll-the-dead' || (config.version != null && config.version !== 1)) return null;
    const old = message.getFlag('world', 'fantikTollTheDead');
    const targets = message.system?.targets ?? message.getFlag('dnd5e', 'targets') ?? [];
    return {legacy:true, damage:true, targets:old?.untargeted ? [] : targets.filter(t => t.token === old?.target),
        save:{ability:'wis', dc:old?.dc}};
}

function recordedTargets(message, config) {
    const targets = config.legacy ? config.targets : (message.system?.targets ?? config.targets ?? []);
    return Array.from(new Map(Array.from(targets).filter(t => typeof t.token === 'string')
        .map(t => [t.token, t])).values());
}

function validSave(save) {
    return Object.hasOwn(ABILITIES, save?.ability) && Number.isInteger(Number(save.dc)) && Number(save.dc) > 0;
}

/** Use the exact recorded token, even if the GM has selected another creature. */
export async function rollRecordedSave(message, {event, button, targetUuid} = {}) {
    if (!game.user.isGM || !message.isContentVisible) return;
    const config = cardConfig(message);
    if (!config) return;
    const targets = recordedTargets(message, config);
    const descriptor = targetUuid ? targets.find(t => t.token === targetUuid) : (targets.length === 1 ? targets[0] : null);
    const dc = Number(config.save?.dc);
    if (!descriptor || !validSave(config.save)) {
        ui.notifications.warn('У картці немає коректної цілі або КС ряткидка.');
        return;
    }
    let token;
    try { token = fromUuidSync(descriptor.token); }
    catch { /* Treat invalid or stale UUIDs like a deleted target. */ }
    if (token?.documentName !== 'Token' || !token.actor?.isOwner || !token.actor.rollSavingThrow) {
        ui.notifications.warn('Ціль цієї картки недоступна. Можливо, її токен видалено.');
        return;
    }
    const key = `${message.id}:${descriptor.token}`;
    if (saving.has(key)) return;
    saving.add(key);
    if (button) button.disabled = true;
    try {
        // Native dnd5e handles bonuses, conditions, advantage, dialog and Dice So Nice.
        // No HP mutation: the GM still decides when to use Apply Damage.
        return await token.actor.rollSavingThrow({event, ability:config.save.ability, target:dc}, {}, {
            data: {
                speaker: ChatMessage.getSpeaker({actor:token.actor, token, scene:token.parent}),
                ...(Number(game.system.version.split('.')[0]) >= 6 ? {system: {origin:message.id}} : {})
            }
        });
    } catch (error) {
        console.error(`${MODULE_ID} | Recorded saving throw failed`, error);
        ui.notifications.error('Не вдалося виконати ряткидок цілі.');
    } finally {
        saving.delete(key);
        if (button) button.disabled = false;
    }
}

/** Read on the GM client only. No HP values are included in replies. */
function inspectWounded(request) {
    const requester = game.users.get(request.requester);
    const token = fromUuidSync(request.targetUuid);
    const caster = fromUuidSync(request.actorUuid);
    const canUseCaster = requester?.character?.uuid === request.actorUuid
        || (caster?.documentName === 'Actor' && (requester?.isGM || caster.testUserPermission?.(requester, 'OWNER')));
    if (!requester?.active || !canUseCaster
        || token?.documentName !== 'Token' || token.parent?.id !== request.sceneId
        || (requester.viewedScene && requester.viewedScene !== request.sceneId)
        || (token.hidden && !requester.isGM)) {
        throw new Error('Недоступна ціль. Обери видиму істоту на своїй сцені.');
    }
    const hp = token.actor?.system?.attributes?.hp;
    if (hp?.value == null || hp?.max == null || !Number.isFinite(Number(hp.value))
        || !Number.isFinite(Number(hp.max)) || Number(hp.max) <= 0) {
        throw new Error('Стан цілі невідомий. Обери стан цілі вручну.');
    }
    return Number(hp.value) < Number(hp.max);
}

/** Request only the wound condition, never arbitrary actor data or mutations. */
export function getWounded({targetUuid, actorUuid, sceneId, signal} = {}) {
    if (signal?.aborted) return Promise.reject(new Error('Вибір скасовано.'));
    if (![targetUuid, actorUuid, sceneId].every(value => typeof value === 'string' && value.length > 0)) {
        return Promise.reject(new Error('Некоректна ціль передбачення шкоди.'));
    }
    const request = {id: foundry.utils.randomID(), requester: game.user.id, targetUuid, actorUuid, sceneId};
    if (game.user.isGM) {
        try { return Promise.resolve(inspectWounded(request)); }
        catch (error) { return Promise.reject(error); }
    }
    const gm = game.users.activeGM;
    if (!gm) return Promise.reject(new Error('GM не підключений. Обери стан цілі вручну.'));
    if (pending.size >= 8) return Promise.reject(new Error('Попередні запити ще виконуються.'));
    request.gm = gm.id;
    return new Promise((resolve, reject) => {
        let timer;
        const settle = (error, result) => {
            if (!pending.delete(request.id)) return;
            clearTimeout(timer);
            signal?.removeEventListener('abort', abort);
            if (error) reject(error); else resolve(result);
        };
        const abort = () => settle(new Error('Вибір скасовано.'));
        pending.set(request.id, {gm: gm.id, settle});
        timer = setTimeout(() => settle(new Error('GM не відповів. Обери стан цілі вручну.')), 8000);
        signal?.addEventListener('abort', abort, {once: true});
        try { emitToOthers(REQUEST, request); }
        catch (error) { settle(error); }
    });
}

/** Read on the GM client only. Never returns AC numbers, only boolean hit/miss (or null if AC unavailable). */
function inspectHits(request) {
    const requester = game.users.get(request.requester);
    const caster = fromUuidSync(request.actorUuid);
    const canUseCaster = requester?.character?.uuid === request.actorUuid
        || (caster?.documentName === 'Actor' && (requester?.isGM || caster.testUserPermission?.(requester, 'OWNER')));
    if (!requester?.active || !canUseCaster
        || (requester.viewedScene && requester.viewedScene !== request.sceneId)
        || !Array.isArray(request.attacks) || !request.attacks.length || request.attacks.length > 32) {
        throw new Error('Некоректний запит перевірки влучань.');
    }
    return request.attacks.map(atk => {
        if (typeof atk?.targetUuid !== 'string' || !atk.targetUuid) return null;
        let token;
        try { token = fromUuidSync(atk.targetUuid); }
        catch { return null; }
        if (token?.documentName !== 'Token' || token.parent?.id !== request.sceneId
            || (token.hidden && !requester.isGM)) return null;
        const natural = Number(atk.natural);
        if (natural === 1) return false;
        if (atk.critical === true || natural === 20) return true;
        const rawAC = token.actor?.system?.attributes?.ac?.value;
        const ac = rawAC == null ? NaN : Number(rawAC);
        const total = Number(atk.total);
        if (!Number.isFinite(ac) || !Number.isFinite(total)) return null;
        return total >= ac;
    });
}

/** Request GM-assisted hit/miss booleans against target AC without exposing AC to players. */
export function checkHits({attacks = [], actorUuid, sceneId, signal} = {}) {
    if (signal?.aborted) return Promise.reject(new Error('Перевірку скасовано.'));
    if (!Array.isArray(attacks) || !attacks.length || attacks.length > 32
        || typeof actorUuid !== 'string' || !actorUuid || typeof sceneId !== 'string' || !sceneId) {
        return Promise.reject(new Error('Некоректні параметри перевірки влучань.'));
    }
    const sanitized = attacks.map(a => ({
        targetUuid: typeof a?.targetUuid === 'string' ? a.targetUuid : '',
        total: Number(a?.total),
        natural: Number.isFinite(Number(a?.natural)) ? Number(a.natural) : null,
        critical: a?.critical === true
    }));
    const request = {id: foundry.utils.randomID(), requester: game.user.id, actorUuid, sceneId, attacks: sanitized};
    if (game.user.isGM) {
        try { return Promise.resolve(inspectHits(request)); }
        catch (error) { return Promise.reject(error); }
    }
    const gm = game.users.activeGM;
    if (!gm) return Promise.reject(new Error('GM не підключений.'));
    if (pendingHits.size >= 8) return Promise.reject(new Error('Попередні запити ще виконуються.'));
    request.gm = gm.id;
    return new Promise((resolve, reject) => {
        let timer;
        const settle = (error, result) => {
            if (!pendingHits.delete(request.id)) return;
            clearTimeout(timer);
            signal?.removeEventListener('abort', abort);
            if (error) reject(error); else resolve(result);
        };
        const abort = () => settle(new Error('Перевірку скасовано.'));
        pendingHits.set(request.id, {gm: gm.id, settle});
        timer = setTimeout(() => settle(new Error('GM не відповів на перевірку влучань.')), 8000);
        signal?.addEventListener('abort', abort, {once: true});
        try { emitToOthers(HITS_REQUEST, request); }
        catch (error) { settle(error); }
    });
}

function hydrateDamageRoll(rollData) {
    if (!rollData) return null;
    try {
        const parsed = typeof rollData === 'string' ? JSON.parse(rollData) : rollData;
        if (!parsed || typeof parsed !== 'object') return null;
        if (CONFIG?.Dice?.DamageRoll?.fromData) return CONFIG.Dice.DamageRoll.fromData(parsed);
        if (typeof Roll?.fromData === 'function') return Roll.fromData(parsed);
    } catch (error) {
        console.warn(`${MODULE_ID} | Could not hydrate recorded damage roll`, error);
    }
    return null;
}

async function toggleInteractiveHit(message, entryId) {
    if (!game.user.isGM || !message || !entryId || togglingHits.has(message.id)) return;
    const liveConfig = cardConfig(message);
    const liveIh = liveConfig?.interactiveHits;
    if (!liveIh || !Array.isArray(liveIh.entries)) return;
    if (!liveIh.entries.some(e => e.id === entryId)) return;
    togglingHits.add(message.id);
    try {
        const nextEntries = liveIh.entries.map(e => e.id === entryId ? {...e, hit: e.hit === false} : {...e});
        const nextHitCount = nextEntries.filter(e => e.hit !== false).length;
        const nextRolls = [];
        for (const e of nextEntries) {
            if (e.hit === false || !e.roll) continue;
            const r = hydrateDamageRoll(e.roll);
            if (r) nextRolls.push(r);
        }
        if (nextHitCount > 0 && liveIh.onFirstHit?.roll) {
            const br = hydrateDamageRoll(liveIh.onFirstHit.roll);
            if (br) nextRolls.push(br);
        }
        await message.update({
            rolls: [...nextRolls],
            [`flags.${MODULE_ID}.spellCard.interactiveHits.entries`]: nextEntries
        });
        const hitsById = Object.fromEntries(nextEntries.map(e => [e.id, e.hit !== false]));
        Hooks.callAll('fantikAutomations.attackHitsChanged', message, {
            hitCount: nextHitCount,
            hitsById,
            targets: recordedTargets(message, liveConfig)
        });
    } catch (error) {
        console.error(`${MODULE_ID} | Interactive hit toggle failed`, error);
        ui.notifications.error('Не вдалося перемкнути стан влучання.');
    } finally {
        togglingHits.delete(message.id);
    }
}

function renderInteractiveHits(message, card, config) {
    if (!game.user?.isGM) return;
    const ih = config.interactiveHits;
    if (!ih || !Array.isArray(ih.entries) || !ih.entries.length) return;
    const hitCount = ih.entries.filter(e => e.hit !== false).length;

    for (const entry of ih.entries) {
        const row = [...card.querySelectorAll('[data-fantik-attack-toggle]')].find(el => el.dataset.fantikAttackToggle === entry.id);
        if (!row) continue;
        const isHit = entry.hit !== false;
        row.style.opacity = isHit ? '1' : '0.45';
        const dmg = row.querySelector('[data-fantik-row-damage]');
        if (dmg) dmg.style.textDecoration = isHit ? '' : 'line-through';
        const badge = row.querySelector('[data-fantik-hit-badge]') ?? [...card.querySelectorAll('[data-fantik-hit-badge]')].find(el => el.dataset.fantikHitBadge === entry.id);
        if (badge) {
            badge.style.display = 'inline-flex';
            badge.textContent = isHit ? '✓' : '✗';
            badge.style.color = isHit ? '#98e2b9' : '#f2958f';
            badge.style.borderColor = isHit ? '#457559' : '#7d3e3a';
            badge.style.background = isHit ? '#1e3326' : '#331e1d';
            badge.style.cursor = 'pointer';
            badge.title = isHit ? 'Влучання · клікни, щоб змінити на Промах' : 'Промах · клікни, щоб змінити на Влучання';
        }
        row.style.cursor = 'pointer';
        row.title = 'GM · клікни по рядку або ✓/✗, щоб перемкнути Влучання / Промах';
    }

    const firstHitEl = card.querySelector('[data-fantik-on-first-hit]');
    if (firstHitEl) firstHitEl.style.opacity = hitCount > 0 ? '1' : '0.45';
    const sumEl = card.querySelector('[data-fantik-hit-sum]');
    if (sumEl) {
        const sum = ih.entries.reduce((acc, e) => acc + (e.hit !== false ? (Number(e.total) || 0) : 0), 0)
            + (hitCount > 0 && ih.onFirstHit?.includeInSum ? (Number(ih.onFirstHit.total) || 0) : 0);
        sumEl.textContent = String(sum);
    }
}

/** Preserve the system's live damage element, with its native event handlers. */
export function renderSpellCard(message, html) {
    const config = cardConfig(message);
    if (!config || !message.isContentVisible) return;
    const content = html.querySelector('.message-content');
    if (!content) return;
    const template = document.createElement('template');
    // Stored message content has passed Foundry's HTML sanitizer.
    template.innerHTML = message.content;
    const card = template.content.querySelector(config.legacy ? '.fantik-toll-card' : '.fantik-spell-card');
    if (!card) return; // Leave the native message intact if the custom markup is unavailable.
    if (config.version === 3 && Array.isArray(config.attacks)) {
        content.replaceChildren(template.content);
        renderAttackChain(message, card, config);
        return;
    }
    const targets = recordedTargets(message, config);
    const tray = game.user.isGM && config.damage !== false && targets.length
        ? content.querySelector('damage-application') : null;
    content.replaceChildren(template.content);
    renderInteractiveHits(message, card, config);
    if (!game.user.isGM || !targets.length) return;
    const controls = document.createElement('div');
    controls.className = 'fantik-spell-damage-controls';
    controls.style.cssText = 'position:relative;text-align:left;margin-top:6px;font:13px/1.4 var(--font-body, sans-serif);';
    if (validSave(config.save)) {
        const slot = card.querySelector('[data-fantik-save]') ?? controls;
        if (slot !== controls) slot.replaceChildren();
        for (const target of targets) {
            const button = document.createElement('button');
            button.type = 'button';
            button.className = 'fantik-recorded-save';
            button.textContent = (targets.length > 1 ? (target.name || 'Ціль') + ' · ' : '')
                + ABILITIES[config.save.ability] + ' · КС ' + Number(config.save.dc);
            button.title = 'Ряткидок за записану ціль';
            button.style.cssText = 'display:block;width:100%;height:auto;min-height:28px;margin:3px 0;padding:4px 6px;white-space:normal;color:inherit;border:1px solid currentColor;border-radius:5px;background:transparent;font:inherit;';
            button.addEventListener('click', event => {
                event.preventDefault();event.stopPropagation();
                void rollRecordedSave(message, {event, button, targetUuid:target.token});
            });
            slot.append(button);
        }
    }
    if (tray) {
        const slot = card.querySelector('[data-fantik-damage]');
        if (slot) slot.replaceChildren(tray); else controls.append(tray);
        tray.open = true;
    }
    if (controls.childElementCount) card.append(controls);
}

/** Resolve recorded identities only on the GM client; never transmit AC or a hit verdict. */
function attackTarget(entry) {
    if (!game.user.isGM || !entry?.target?.token) return null;
    try {
        const token = fromUuidSync(entry.target.token);
        return token?.documentName === 'Token' && token.actor?.isOwner
            && token.actor.uuid === entry.target.actor ? token : null;
    } catch { return null; }
}

const attackHints = {
    miss:{label:'Промах', text:'Ймовірно не влучає'},
    hit:{label:'Влучає', text:'Ймовірно влучає'},
    critical:{label:'Крит', text:'Критичне влучання'},
    fumble:{label:'Промах', text:'Натуральна 1'},
    unknown:{label:'КЗ', text:'AC недоступний'}
};

/** Advisory only: current AC, retained d20, no cover/reaction/conditional adjudication. */
function attackVerdict(message, entry) {
    if (!game.user.isGM || !message.isContentVisible) return null;
    const token = attackTarget(entry);
    const roll = message.rolls?.[entry.attackRoll];
    if (!token || !isRollEvaluated(roll)) return null;
    const natural = roll.dice?.find(d => d.faces === 20)?.results.find(r => r.active !== false && !r.discarded)?.result;
    const rawAC = token.actor.system?.attributes?.ac?.value;
    const ac = rawAC == null ? NaN : Number(rawAC);
    if (natural === 1) return 'fumble';
    if (roll.isCritical === true || natural === 20) return 'critical';
    if (!Number.isFinite(ac) || !Number.isFinite(roll.total)) return 'unknown';
    return roll.total >= ac ? 'hit' : 'miss';
}

export function recordedAttackHint(message, entry) {
    return attackHints[attackVerdict(message, entry)]?.text ?? null;
}

// Cards published before 0.9.5 offered both actions. An explicit empty list is read-only.
function attackButtons(config) {
    const kinds = ['damage','healing'];
    if (config?.buttons === undefined) return kinds;
    if (!Array.isArray(config.buttons)) return [];
    return [...new Set(config.buttons.filter(k => kinds.includes(k)))];
}

/** One explicit GM action, one recorded roll, one exact target. Native traits/HP rules apply. */
export async function applyRecordedAttack(message, {entryId, kind, multiplier = 1} = {}) {
    if (!game.user.isGM || !message.isContentVisible || !['damage','healing'].includes(kind)) return false;
    if (typeof entryId !== 'string' || !/^[a-zA-Z0-9_-]{1,64}$/.test(entryId)) return false;
    if (game.users?.activeGM && game.users.activeGM.id !== game.user.id) {
        ui.notifications.warn('Застосування виконує активний GM, щоб уникнути подвійного списання.');
        return false;
    }
    const config = cardConfig(message);
    if (!attackButtons(config).includes(kind)) return false;
    const entry = config?.version === 3 ? config.attacks?.find(e => e.id === entryId) : null;
    const token = attackTarget(entry);
    const roll = entry && Number.isInteger(entry.damageRoll) && message.rolls?.[entry.damageRoll];
    if (!token?.actor?.applyDamage || !(roll instanceof CONFIG.Dice.DamageRoll) || !isRollEvaluated(roll)
        || !Number.isFinite(roll.total) || ![0.5,1,2].includes(Number(multiplier))) return false;
    const receipt = message.getFlag(MODULE_ID, 'attackApplications')?.[entryId];
    const key = `${message.id}:${entryId}`;
    if (receipt || applyingAttacks.has(key)) return false;
    applyingAttacks.add(key);
    let begun = false;
    try {
        // Receipt persists across card updates and reloads. An interrupted mutation is
        // deliberately not retried: the GM must check HP manually in that case.
        await message.update({[`flags.${MODULE_ID}.attackApplications.${entryId}`]:{state:'pending',kind}});
        if (message.getFlag(MODULE_ID,'attackApplications')?.[entryId]?.state !== 'pending') return false;
        begun = true;
        await token.actor.applyDamage([{value:Math.max(0,roll.total),
            type:kind === 'healing' ? 'healing' : roll.options.type,
            properties:new Set(kind === 'healing' ? [] : (roll.options.properties ?? []))}],
        {multiplier:Number(multiplier),isDelta:true,origin:message,fantikEntryId:entryId});
        await message.update({[`flags.${MODULE_ID}.attackApplications.${entryId}`]:{state:'done',kind}});
        return true;
    } catch (error) {
        console.error(MODULE_ID + ' | Recorded attack application', error);
        ui.notifications.error(begun ? 'Результат застосування не підтверджено. Перевір HP вручну; повторне застосування заблоковано.'
            : 'Не вдалося записати застосування. HP не змінено.');
        return false;
    } finally { applyingAttacks.delete(key); }
}

// Pending choices belong to this GM's client, never to player-visible message content.
const selections = new WeakMap();

function renderHitSelection(message, card, entries, host, kinds) {
    const state = selections.get(message) ?? {hits:new Map(), busy:false};
    selections.set(message,state);
    const controls = [];
    const summary = document.createElement('div');
    summary.className = 'fantik-selected-total';
    summary.setAttribute('aria-live','polite');
    const actions = document.createElement('div');
    actions.className = 'fantik-hit-actions';
    const slots = [...card.querySelectorAll('[data-fantik-entry]')];
    for (const [index,entry] of entries.entries()) {
        const row = slots.find(el => el.dataset.fantikEntry === entry.id);
        if (!row) continue;
        const button = document.createElement('button');
        button.type = 'button';
        button.className = 'fantik-hit-choice';
        const verdict = attackVerdict(message,entry);
        // Seed only the GM's local choices. A rerender must not overwrite a manual ruling.
        if (!state.hits.has(entry.id) && verdict && verdict !== 'unknown') {
            state.hits.set(entry.id,verdict === 'hit' || verdict === 'critical');
        }
        const mark = document.createElement('span');
        mark.setAttribute('aria-hidden','true');
        const badge = document.createElement('strong');
        badge.className = 'fantik-attack-hint';
        button.append(mark,badge);
        row.append(button);
        row.addEventListener('click', event => {
            if (event.target.closest('a') || state.busy || button.disabled) return;
            event.preventDefault();
            event.stopPropagation();
            state.hits.set(entry.id,!state.hits.get(entry.id));
            refresh();
        });
        controls.push({row,button,entry,verdict,mark,badge,number:entry.number ?? index+1});
    }
    const fire = entries.every(e => message.rolls[e.damageRoll]?.options?.type === 'fire');
    const buttons = kinds.map(kind => {
        const button = document.createElement('button');
        button.type = 'button';
        button.dataset.kind = kind;
        button.innerHTML = kind === 'damage'
            ? `<i class="fas ${fire ? 'fa-fire-flame-curved' : 'fa-sword'}" aria-hidden="true"></i>Шкода <b></b>`
            : '<i class="fas fa-heart" aria-hidden="true"></i>Зцілити <b></b>';
        button.addEventListener('click',async event => {
            event.stopPropagation();
            if (state.busy || !game.user.isGM || !message.isContentVisible) return;
            const selected = controls.filter(c => !c.button.disabled && state.hits.get(c.entry.id));
            if (!selected.length) return;
            state.busy = true;
            refresh();
            try {
                // One native application and receipt per hit, even for repeated targets.
                for (const {entry} of selected) {
                    if (!await applyRecordedAttack(message,{entryId:entry.id,kind})) break;
                }
            } finally {
                state.busy = false;
                // Each receipt may have replaced the entire rendered card.
                (state.refresh ?? refresh)();
                delete state.refresh;
            }
        });
        actions.append(button);
        return button;
    });
    function refresh() {
        const receipts = message.getFlag(MODULE_ID,'attackApplications') ?? {};
        const inactive = game.users?.activeGM && game.users.activeGM.id !== game.user.id;
        let count = 0, sum = 0, applied = 0;
        for (const {entry,row,button,verdict,mark,badge,number} of controls) {
            const receipt = receipts[entry.id];
            if (receipt?.state === 'done') applied++;
            const hit = state.hits.get(entry.id);
            const roll = message.rolls[entry.damageRoll];
            const available = attackTarget(entry) && isRollEvaluated(roll) && Number.isFinite(roll.total);
            button.disabled = !!(inactive || state.busy || receipt || !available);
            const outcome = hit ? (verdict === 'critical' ? 'critical' : 'hit') : hit === false ? 'miss' : 'unknown';
            mark.textContent = receipt ? (receipt.state === 'done' ? '✓' : '…') : hit ? '✓' : hit === false ? '×' : '?';
            badge.textContent = receipt ? (receipt.state === 'done' ? 'Готово' : 'Перевір') : attackHints[outcome].label;
            button.setAttribute('aria-label',`№${number} · ${entry.target.name} · ${badge.textContent}`);
            button.setAttribute('aria-pressed',String(!!receipt || !!hit));
            row.dataset.outcome = receipt ? 'done' : outcome;
            row.title = receipt ? (receipt.state === 'done' ? 'Застосовано' : 'Перевір застосування вручну.')
                : !available ? 'Ціль недоступна' : [attackHints[verdict]?.text,hit ? 'Позначити промах' : 'Позначити влучання'].filter(Boolean).join(' · ');
            if (hit && !receipt && available) {
                count++;
                sum += Math.max(0,roll.total);
            }
        }
        const settled = applied > 0 && !count;
        summary.textContent = settled ? `Застосовано ${applied} / ${entries.length}` : `${count} / ${entries.length}`;
        summary.title = settled ? 'Застосовано атак' : 'Обрано влучань';
        actions.hidden = settled;
        for (const button of buttons) {
            const damage = button.dataset.kind === 'damage';
            button.querySelector('b').textContent = damage || buttons.length === 1 ? sum : '';
            button.title = damage ? `Завдати ${sum} шкоди до опорів та імунітетів` : `Зцілити на ${sum} HP`;
            button.disabled = !!inactive || state.busy || !count;
        }
    }
    host.replaceChildren(actions);
    const name = card.querySelector('.fantik-target-name');
    if (name && card.querySelectorAll('.fantik-target-name').length === 1) name.append(summary);
    else host.prepend(summary);
    if (state.busy) state.refresh = refresh;
    refresh();
}

function renderAttackChain(message, card, config) {
    const host = card.querySelector('[data-fantik-chain-controls]');
    // Older Script macros already draw an illustrated frame. Keep the controls inside that frame.
    const frame = card.firstElementChild;
    if (frame?.matches('div') && frame.querySelector(':scope > header + img')
        && card.childElementCount === (host ? 2 : 1)) {
        card.classList.add('fantik-illustrated');
        if (host) frame.append(host);
    }
    // Do not even resolve target UUIDs on player clients. Verdicts are DOM-only.
    if (!game.user.isGM) return;
    const kinds = attackButtons(config);
    if (!kinds.length) return;
    const entries = config.attacks.filter(e => e?.target?.token && e?.target?.actor);
    if (host && entries.length && (config.multi || entries.length > 1)) {
        const ids = new Set([...card.querySelectorAll('[data-fantik-entry]')].map(el => el.dataset.fantikEntry));
        if (entries.every(e => ids.has(e.id))) return renderHitSelection(message,card,entries,host,kinds);
    }
    for (const entry of entries) {
        const hint = recordedAttackHint(message, entry);
        const slot = [...card.querySelectorAll('[data-fantik-hit]')].find(e => e.dataset.fantikHit === entry.id);
        if (!hint || !slot) continue;
        slot.textContent = `GM · ${hint}`;
        slot.title = 'За поточним AC. Укриття, реакції та інші умови перевіряє GM.';
        slot.style.cssText = 'margin-top:5px;color:#dfcda5;font:10px/1.4 sans-serif;';
    }
    if (!host || !entries.length) return;
    host.replaceChildren();
    const select = document.createElement('select');
    select.hidden = entries.length === 1;
    select.ariaLabel = 'Застосувати результат до цілі';
    select.style.cssText = 'width:100%;height:30px;color:#eee9de;background:#25272b;border:1px solid #777168;border-radius:5px;font:12px sans-serif;';
    for (const entry of entries) {
        const option = document.createElement('option'); option.value=entry.id;
        option.textContent=`${config.attacks.indexOf(entry)+1}. ${entry.target.name || 'Ціль'}`;
        select.append(option);
    }
    select.value = entries.some(e => e.id === config.active) ? config.active : entries.at(-1).id;
    const actions = document.createElement('div');
    actions.className = 'fantik-hit-actions';
    const note = document.createElement('div'); note.style.cssText='font:10px/1.4 sans-serif;margin-top:5px;color:#c7c2b9;';
    const buttons = kinds.map(kind => {
        const button = document.createElement('button'); button.type='button';
        button.className='fantik-recorded-attack';button.dataset.kind=kind;
        button.textContent = kind === 'damage' ? 'Завдати шкоди' : 'Зцілити';
        button.addEventListener('click', async event => {
            event.preventDefault();event.stopPropagation();
            const entryId=select.value;
            buttons.forEach(b=>b.disabled=true);
            await applyRecordedAttack(message,{entryId,kind});refresh();
        });
        actions.append(button);return button;
    });
    function refresh() {
        const entry=entries.find(e=>e.id===select.value);
        const receipt=message.getFlag(MODULE_ID,'attackApplications')?.[entry?.id];
        const target=attackTarget(entry);
        buttons.forEach(b=>b.disabled=!!receipt || !target);
        note.textContent=receipt?.state==='done' ? (receipt.kind==='healing'?'Зцілення застосовано.':'Шкоду застосовано.')
            : receipt ? 'Перевір застосування вручну.' : !target ? 'Записана ціль недоступна.' : '';
    }
    select.addEventListener('change',refresh);host.append(select,actions,note);refresh();
}

/** Produce a typed message without needing an Item, activity, slot, or scene. */
export function buildCardData({content = '', caster, casterToken, targets = [], save, damageRolls = [], showRolls = true,
    rollMode = game.settings.get('core', 'rollMode')} = {}) {
    const descriptors = [];
    for (const target of targets) {
        const token = target?.document ?? target;
        const descriptor = token?.documentName === 'Token'
            ? {actor:token.actor?.uuid, token:token.uuid, name:token.name, img:token.texture?.src}
            : target;
        if (typeof descriptor?.token !== 'string' || typeof descriptor?.actor !== 'string') continue;
        if (!descriptors.some(t => t.token === descriptor.token)) descriptors.push({
            actor:descriptor.actor, token:descriptor.token, name:descriptor.name ?? '', img:descriptor.img ?? ''
        });
    }
    const normalizedSave = validSave(save) ? {ability:save.ability, dc:Number(save.dc)} : null;
    const data = {
        speaker: ChatMessage.getSpeaker(caster ? {actor:caster, ...(casterToken ? {
            token:casterToken.document ?? casterToken, scene:(casterToken.document ?? casterToken).parent
        } : {})} : {alias:game.user.name}),
        content:'<section class="fantik-spell-card">' + content
            + (showRolls && damageRolls.length ? '<div data-fantik-rolls>' + damageBreakdown(damageRolls) + '</div>' : '') + '</section>',
        rolls:[...damageRolls],
        flags:{[MODULE_ID]:{spellCard:{version:2, targets:descriptors, save:normalizedSave, damage:!!damageRolls.length}}}
    };
    if (damageRolls.length) {
        data.type = 'damage';
        data.system = {targets:descriptors};
        if (normalizedSave && ['none', 'half', 'full'].includes(save.onSave)) data.system.onSave = save.onSave;
    }
    ChatMessage.applyRollMode(data, rollMode);
    return data;
}

/** Publish already evaluated damage after DSN; never roll, consume, or apply HP here. */
export async function createCard(options = {}) {
    const data = buildCardData(options);
    // Keep all dice and their types. Do not silently evaluate or reroll a supplied roll.
    if (data.rolls.some(roll => !isRollEvaluated(roll))) throw new Error('Передай вже обчислені кидки шкоди.');
    if (game.dice3d?.showForRoll && data.rolls.length) {
        data.flags['dice-so-nice'] = {skip:true};
        const recipients = (data.whisper ?? []).map(u => typeof u === 'string' ? u : u.id);
        const isPublic = !data.blind && !recipients.length;
        const viewers = isPublic ? null : [...new Set([...recipients, ...(!data.blind ? [game.user.id] : [])])];
        const maySee = isPublic || viewers.includes(game.user.id);
        for (const roll of data.rolls) {
            if (!isPublic && !viewers.length) continue;
            try { await game.dice3d.showForRoll(roll, game.user, true, viewers, !maySee); }
            catch (error) { console.warn(MODULE_ID + ' | Dice animation unavailable', error); }
        }
    }
    return ChatMessage.create(data);
}

export function initSpellCards() {
    registerSocketHandler(REQUEST, request => {
        // Only the designated GM answers. No socket request ever applies damage.
        if (!game.user.isGM || request?.gm !== game.user.id || game.users.activeGM?.id !== game.user.id
            || typeof request.id !== 'string' || typeof request.requester !== 'string'
            || ![request.targetUuid, request.actorUuid, request.sceneId].every(value => typeof value === 'string')) return;
        const reply = {id: request.id, recipient: request.requester, gm: game.user.id};
        try { reply.wounded = inspectWounded(request); }
        catch { reply.error = 'Не вдалося перевірити стан цілі. Обери стан цілі вручну.'; }
        emitToOthers(RESPONSE, reply);
    });
    registerSocketHandler(RESPONSE, reply => {
        if (reply?.recipient !== game.user.id) return;
        const entry = pending.get(reply.id);
        if (!entry || entry.gm !== reply.gm) return;
        if (typeof reply.wounded === 'boolean') entry.settle(null, reply.wounded);
        else if (reply.error) entry.settle(new Error('Не вдалося перевірити стан цілі. Обери стан цілі вручну.'));
    });
    registerSocketHandler(HITS_REQUEST, request => {
        if (!game.user.isGM || request?.gm !== game.user.id || game.users.activeGM?.id !== game.user.id
            || typeof request.id !== 'string' || typeof request.requester !== 'string'
            || typeof request.actorUuid !== 'string' || typeof request.sceneId !== 'string') return;
        const reply = {id: request.id, recipient: request.requester, gm: game.user.id};
        try { reply.hits = inspectHits(request); }
        catch { reply.error = 'Не вдалося перевірити влучання.'; }
        emitToOthers(HITS_RESPONSE, reply);
    });
    registerSocketHandler(HITS_RESPONSE, reply => {
        if (reply?.recipient !== game.user.id) return;
        const entry = pendingHits.get(reply.id);
        if (!entry || entry.gm !== reply.gm) return;
        if (Array.isArray(reply.hits)) entry.settle(null, reply.hits);
        else if (reply.error) entry.settle(new Error('Не вдалося перевірити влучання.'));
    });
    Hooks.on('dnd5e.renderChatMessage', renderSpellCard);
    // Standalone attack cards also render through Foundry's base message path.
    // Restrict the fallback to v3 or interactiveHits (when all hits were toggled off) so native trays keep their lifecycle.
    Hooks.on('renderChatMessageHTML', (message, html) => {
        const cfg = cardConfig(message);
        if (cfg?.version === 3) renderSpellCard(message, html);
        else if (cfg?.interactiveHits) {
            const card = html?.querySelector?.('.fantik-spell-card');
            if (card) renderInteractiveHits(message, card, cfg);
        }
    });
    // Capture-phase delegated click handler survives chat-log re-renders, popouts, and any bubble-phase stopPropagation().
    if (typeof document?.addEventListener === 'function' && !globalThis[Symbol.for('fantik.spellCards.clickDelegated')]) {
        globalThis[Symbol.for('fantik.spellCards.clickDelegated')] = true;
        document.addEventListener('click', event => {
            if (!game.user?.isGM) return;
            const target = event.target;
            if (!target?.closest || target.closest('a.inline-roll')) return;
            const toggle = target.closest('[data-fantik-hit-badge], [data-fantik-attack-toggle]');
            if (!toggle) return;
            const msgEl = toggle.closest('[data-message-id]');
            const message = msgEl ? game.messages?.get?.(msgEl.dataset.messageId) : null;
            if (!message) return;
            const entryId = toggle.dataset.fantikHitBadge || toggle.dataset.fantikAttackToggle;
            if (!entryId) return;
            event.preventDefault();
            event.stopPropagation();
            void toggleInteractiveHit(message, entryId);
        }, true);
    }
}

export const spellCards = Object.freeze({version: 6, getWounded, checkHits, buildCardData, createCard, rollRecordedSave, applyRecordedAttack});
