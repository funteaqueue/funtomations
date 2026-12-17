import {MODULE_ID} from '../../framework/constants.js';
import {registry} from '../../framework/registry.js';

/**
 * Hot Streak (WoW p41 General Feat) — passive automation for any character with
 * the "Hot Streak" feat:
 *   1. Fire Mastery: Fire damage from the caster's spells automatically ignores
 *      Fire Resistance during dnd5e damage calculation.
 *   2. Ignite: Whenever Fire damage from the caster's spells is applied to a
 *      creature (Fireball, Fire Bolt, Scorching Ray, Chromatic Orb, Spellfire
 *      Burst, etc.), applies/updates a visible "Горіння · Nd4" Burning effect
 *      with a numbered flame icon and a slow-burning Sequencer/JB2A fire ring
 *      around the token's edges.
 *   3. Start-of-turn Burning tick: At the start of a burning combatant's turn,
 *      automatically rolls Nd4 Fire damage and posts a compact damage card with
 *      native Apply Damage (survives page reloads on the active GM client).
 *   4. Auto-extinguish: Deleting the Burning effect ends the fire-ring VFX.
 */

const EFFECT_PREFIX = 'Горіння · ';
const FEAT_NAME_RE = /hot\s*streak|гаряча\s*серія/i;
const FIRE_DICE_APPEARANCE = {
    foreground: '#fff1c2', background: '#c93214', outline: '#380904',
    edge: '#ff962e', texture: 'fire', material: 'metal'
};
const refreshingBurn = new Map();
const firedTurns = new Set();
const actorQueues = new Map();

const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const svgUri = svg => typeof btoa === 'function' ? `data:image/svg+xml;base64,${btoa(svg)}` : `data:image/svg+xml,${encodeURIComponent(svg)}`;
const withTimeout = (promise, ms) => new Promise((resolve, reject) => {
    const t = setTimeout(() => resolve('timeout'), ms);
    Promise.resolve(promise).then(v => { clearTimeout(t); resolve(v); }, e => { clearTimeout(t); reject(e); });
});

export function igniteIconUri(stacks) {
    const n = Math.max(1, Math.min(99, Math.floor(Number(stacks) || 1)));
    const fs = n >= 10 ? 27 : 31;
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64" viewBox="0 0 64 64"><defs><linearGradient id="g" x1="0" y1="1" x2="0" y2="0"><stop stop-color="#c92a14"/><stop offset=".55" stop-color="#ff7a24"/><stop offset="1" stop-color="#ffe07d"/></linearGradient></defs><rect x="2" y="2" width="60" height="60" rx="14" fill="#1b110d" fill-opacity=".86" stroke="#ff8b3d" stroke-width="2.5"/><path d="M33 7c6 10 17 16 17 29a18 18 0 0 1-36 0c0-8 4-15 9-20-1 5 1 8 3 10 0-8 4-14 7-19z" fill="url(#g)"/><text x="32" y="48" text-anchor="middle" font-family="sans-serif" font-weight="800" font-size="${fs}" fill="#ffffff" stroke="#1b0c06" stroke-width="6" stroke-linejoin="round" paint-order="stroke">${n}</text></svg>`;
    return svgUri(svg);
}

/** Whether `actor` owns an enabled Hot Streak feat. */
export function hasHotStreak(actor) {
    if (!actor?.items) return false;
    for (const item of actor.items) {
        const name = String(item.name ?? '');
        const id = String(item.system?.identifier ?? '');
        if (!FEAT_NAME_RE.test(name) && id !== 'hot-streak') continue;
        const disabled = item.flags?.[MODULE_ID]?.disabledAutomations;
        if (Array.isArray(disabled) && disabled.includes('hot-streak')) continue;
        return true;
    }
    return false;
}

/** Resolve the casting actor from a damage application's originating ChatMessage. */
export function resolveDamageCaster(options) {
    const msg = options?.origin ?? options?.originatingMessage ?? null;
    if (!msg) return {msg: null, caster: null};
    const tickCasterUuid = msg.flags?.[MODULE_ID]?.hotStreakTick?.casterUuid;
    if (tickCasterUuid && typeof fromUuidSync === 'function') {
        try {
            const doc = fromUuidSync(tickCasterUuid);
            if (doc?.documentName === 'Actor') return {msg, caster: doc};
        } catch {}
    }
    const pyroActorUuid = msg.flags?.world?.fantikPyroCast?.actor;
    if (pyroActorUuid && typeof fromUuidSync === 'function') {
        try {
            const doc = fromUuidSync(pyroActorUuid);
            if (doc?.documentName === 'Actor') return {msg, caster: doc};
        } catch {}
    }
    if (msg.speaker?.scene && msg.speaker?.token) {
        const token = game.scenes?.get?.(msg.speaker.scene)?.tokens?.get?.(msg.speaker.token);
        if (token?.actor && (!msg.speaker.actor || token.actor.id === msg.speaker.actor)) return {msg, caster: token.actor};
    }
    if (msg.speaker?.actor) {
        const actor = game.actors?.get?.(msg.speaker.actor) ?? null;
        if (actor) return {msg, caster: actor};
    }
    return {msg, caster: null};
}

/** Count how many Fire damage instances were in the originating message. */
export function countFireHits(msg, entryId) {
    if (!msg) return 0;
    const rolls = Array.isArray(msg.rolls) ? msg.rolls : [];
    if (entryId != null) {
        const entry = msg.flags?.[MODULE_ID]?.spellCard?.attacks?.find(a => a.id === entryId);
        const roll = rolls[entry?.damageRoll];
        return roll?.options?.type === 'fire' && roll.total > 0 ? 1 : 0;
    }
    let fireRolls = 0;
    for (const r of rolls) {
        const type = String(r?.options?.type ?? '').toLowerCase();
        if (type === 'fire' && Number(r?.total) > 0) fireRolls++;
    }
    return fireRolls;
}

/** Read current Burning / Ignite stack count on an actor. */
export function readIgniteStacks(actor) {
    let best = 0;
    for (const ef of Array.from(actor?.effects ?? [])) {
        if (ef.disabled) continue;
        const hs = Number(ef.flags?.[MODULE_ID]?.hotStreakIgnite?.stacks);
        if (Number.isFinite(hs) && hs > best) { best = hs; continue; }
        const py = Number(ef.flags?.[MODULE_ID]?.pyromancerIgnite?.stacks);
        if (Number.isFinite(py) && py > best) { best = py; continue; }
        const hasBurning = ef.statuses?.has?.('burning')
            || (Array.isArray(ef.statuses) && ef.statuses.includes('burning'))
            || /^(burning|горіння)/i.test(String(ef.name ?? ''));
        if (hasBurning && best < 1) best = 1;
    }
    return best;
}

function getTargetToken(actor) {
    if (actor?.isToken && actor.token?.object) return actor.token.object;
    const active = actor?.getActiveTokens?.(true, false) ?? [];
    return active[0] ?? null;
}

async function playBurnRingVfx(tokenObj, burnName, sceneId) {
    const reduced = typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    if (reduced || !tokenObj || !game.modules?.get?.('sequencer')?.active
        || typeof Sequence === 'undefined' || typeof Sequencer === 'undefined') return;
    const avail = keys => keys.find(k => { try { return !!Sequencer.Database.getEntry(k); } catch { return false; } });
    const flameKey = avail(['jb2a.flames.orange.03.2x1', 'jb2a.flames.orange.03.1x1', 'jb2a.flames.02.orange']);
    try { await withTimeout(Sequencer.EffectManager.endEffects({name: burnName, ...(sceneId ? {sceneId} : {})}), 800); } catch {}
    try {
        const gSize = Number(globalThis.canvas?.grid?.size || 100);
        const tokW = Number(tokenObj.w) || gSize;
        const tokH = Number(tokenObj.h) || gSize;
        const tokHUnits = tokH / gSize;
        const seq = new Sequence();
        // Pure non-spinning burning along the bottom ~160° arc (~35% of token height), masked to token silhouette.
        if (flameKey) {
            const ef = seq.effect()
                .file(flameKey)
                .attachTo(tokenObj)
                .size({width: tokW * 1.18, height: tokH * 0.56})
                .spriteOffset({y: tokHUnits * 0.28}, {gridUnits: true})
                .playbackRate(0.55)
                .opacity(0.88)
                .duration(600000)
                .name(burnName)
                .fadeIn(350)
                .fadeOut(450);
            if (typeof ef.mask === 'function') ef.mask(tokenObj);
        } else {
            seq.effect()
                .attachTo(tokenObj)
                .spriteOffset({y: tokHUnits * 0.30}, {gridUnits: true})
                .shape('ellipse', {width: tokW * 0.98, height: tokH * 0.35, fillColor: '#ff6a1a', fillAlpha: 0.45, lineSize: 1.5, lineColor: '#ffb347'})
                .duration(600000)
                .name(burnName)
                .fadeIn(350)
                .fadeOut(450);
        }
        Promise.resolve(seq.play({local: false})).catch(err => console.warn(`${MODULE_ID} | hotStreak burn VFX`, err));
    } catch (err) {
        console.warn(`${MODULE_ID} | hotStreak burn VFX`, err);
    }
}

/** 1. Fire Mastery: ignore Fire Resistance on Fire spells from a Hot Streak caster. */
export function onPreCalculateDamage(targetActor, damages, options) {
    if (!registry.isEnabled('hot-streak')) return;
    if (!Array.isArray(damages) || !damages.some(d => String(d?.type ?? '').toLowerCase() === 'fire')) return;
    const {caster} = resolveDamageCaster(options);
    if (!caster || !hasHotStreak(caster)) return;
    options.ignore ??= {};
    if (options.ignore === true || options.ignore.resistance === true) return;
    if (!(options.ignore.resistance instanceof Set)) {
        options.ignore.resistance = new Set(Array.isArray(options.ignore.resistance) ? options.ignore.resistance : []);
    }
    options.ignore.resistance.add('fire');
}

/** 2. Ignite: stack Burning whenever Fire damage from a Hot Streak caster is applied. */
export async function onApplyDamage(targetActor, amount, options) {
    if (!registry.isEnabled('hot-streak')) return;
    if (!targetActor?.isOwner || !(Number(amount) > 0)) return;
    const {msg, caster} = resolveDamageCaster(options);
    if (!msg || !caster || !hasHotStreak(caster)) return;
    // Burning ticks must not self-stack!
    if (msg.flags?.[MODULE_ID]?.hotStreakTick || msg.flags?.world?.fantikPyroIgniteTick) return;
    const fireHits = countFireHits(msg, options.fantikEntryId);
    if (fireHits < 1) return;

    const actorKey = targetActor.uuid ?? targetActor.id;
    const prevJob = actorQueues.get(actorKey) ?? Promise.resolve();
    const job = prevJob.then(async () => {
        const prevStacks = readIgniteStacks(targetActor);
        const newStacks = prevStacks + fireHits;
        const tokenObj = getTargetToken(targetActor);
        const tokenUuid = tokenObj?.document?.uuid ?? targetActor.token?.uuid ?? targetActor.uuid;
        const sceneId = tokenObj?.document?.parent?.id ?? globalThis.canvas?.scene?.id ?? null;
        const burnVfxName = `fantik-hotstreak-burn-${tokenUuid}`;

        const stale = Array.from(targetActor.effects ?? [])
            .filter(ef => ef.flags?.[MODULE_ID]?.hotStreakIgnite || ef.flags?.[MODULE_ID]?.pyromancerIgnite)
            .map(ef => ef.id);
        if (stale.length) {
            refreshingBurn.set(burnVfxName, Date.now() + 2500);
            try { await targetActor.deleteEmbeddedDocuments('ActiveEffect', stale); } catch {}
        }

        const effectData = {
            name: `${EFFECT_PREFIX}${newStacks}d4`,
            img: igniteIconUri(newStacks),
            statuses: ['burning'],
            duration: {rounds: 100},
            description: `<p>Hot Streak · Ignite: <b>${newStacks}d4</b> шкоди вогнем на початку ходу (дія, щоб загасити).</p>`,
            flags: {
                [MODULE_ID]: {
                    hotStreakIgnite: {
                        stacks: newStacks,
                        casterUuid: caster.uuid,
                        tokenUuid,
                        sceneId,
                        burnVfxName
                    }
                }
            }
        };
        try {
            await targetActor.createEmbeddedDocuments('ActiveEffect', [effectData]);
            if (tokenObj) void playBurnRingVfx(tokenObj, burnVfxName, sceneId);
        } catch (error) {
            console.error(`${MODULE_ID} | hotStreak: failed to apply Ignite effect`, error);
        }
    });
    actorQueues.set(actorKey, job.finally(() => { if (actorQueues.get(actorKey) === job) actorQueues.delete(actorKey); }));
    return job;
}

/** 3. Auto-extinguish fire ring when the Burning effect is deleted. */
function onDeleteEffect(effect) {
    try {
        const meta = effect?.flags?.[MODULE_ID]?.hotStreakIgnite;
        if (!meta?.burnVfxName || typeof Sequencer === 'undefined') return;
        if ((refreshingBurn.get(meta.burnVfxName) ?? 0) > Date.now()) return;
        const stillBurning = Array.from(effect.parent?.effects ?? [])
            .some(e => e.id !== effect.id && !e.disabled && e.flags?.[MODULE_ID]?.hotStreakIgnite);
        if (stillBurning) return;
        void Sequencer.EffectManager.endEffects({name: meta.burnVfxName, ...(meta.sceneId ? {sceneId: meta.sceneId} : {})});
    } catch {}
}

/** 4. Start-of-turn Burning damage card (runs on the active GM client; survives F5). */
async function onCombatTurnChange(combat) {
    try {
        if (!registry.isEnabled('hot-streak')) return;
        if (!game.user?.isGM || (game.users?.activeGM && game.users.activeGM.id !== game.user.id)) return;
        const combatant = combat?.combatant;
        const actor = combatant?.actor;
        if (!actor) return;
        const ef = Array.from(actor.effects ?? [])
            .find(e => !e.disabled && Number(e.flags?.[MODULE_ID]?.hotStreakIgnite?.stacks) > 0);
        if (!ef) return;
        const meta = ef.flags[MODULE_ID].hotStreakIgnite;
        const turnKey = `${combat.id}:${combat.round}:${combat.turn}:${combatant.id}`;
        if (firedTurns.has(turnKey)) return;
        firedTurns.add(turnKey);
        if (firedTurns.size > 40) firedTurns.delete(firedTurns.values().next().value);

        const stacks = Math.max(1, Math.floor(Number(meta.stacks) || 1));
        const Damage = CONFIG.Dice?.DamageRoll ?? Roll;
        const roll = await new Damage(`${stacks}d4`, {}, {type: 'fire', properties: ['mgc']}).evaluate();
        for (const die of roll.dice ?? []) {
            die.options = {...(die.options ?? {}), appearance: FIRE_DICE_APPEARANCE};
        }
        const privacy = {};
        ChatMessage.applyMode(privacy);
        const whisper = privacy.whisper ?? [];
        const blind = !!privacy.blind;
        const publicRoll = !blind && !whisper.length;
        const viewers = publicRoll ? null : [...new Set([...whisper.map(u => u.id ?? u), ...(!blind ? [game.user.id] : [])])];
        const maySee = !blind || whisper.some(u => (u.id ?? u) === game.user.id);

        if (game.modules?.get?.('dice-so-nice')?.active && game.dice3d?.showForRoll && (publicRoll || viewers.length)) {
            try { await withTimeout(game.dice3d.showForRoll(roll, game.user, true, viewers, !maySee), 8000); }
            catch (err) { console.warn(`${MODULE_ID} | hotStreak DSN unavailable`, err); }
        }

        const tokenDoc = combatant.token ?? (meta.tokenUuid && typeof fromUuidSync === 'function' ? fromUuidSync(meta.tokenUuid) : null);
        const targetDesc = tokenDoc?.uuid && actor.uuid
            ? [{token: tokenDoc.uuid, actor: actor.uuid, name: tokenDoc.name ?? actor.name, img: tokenDoc.texture?.src ?? ''}]
            : [];
        const diceTxt = roll.dice.flatMap(d => d.results.map(r => esc(r.result))).join(' | ');
        const tooltip = `${esc(roll.formula)}(${diceTxt}) = <b>${esc(roll.total)}</b>`;
        const anchor = roll.toAnchor({
            classes: ['inline-dsn-hidden'],
            dataset: {tooltipHtml: tooltip},
            attrs: {style: 'display:inline-flex;align-items:center;gap:5px;color:#ff9d57;background:none;border:0;padding:0;font-weight:700'}
        });
        anchor.innerHTML = `<i class="fas fa-dice-d4" aria-hidden="true" style="font-size:15px;color:#ffd27d;line-height:1"></i><span>${esc(roll.total)}</span>`;
        const content = `<section class="fantik-spell-card" style="box-sizing:border-box;overflow:hidden;background:#1f1b1a;color:#f7ede2;border:1px solid #8c5334;border-radius:9px;padding:10px;font:12px/1.4 sans-serif"><div style="display:flex;justify-content:space-between;gap:6px;color:#d9a477;font-size:9px;letter-spacing:.9px"><span>HOT STREAK · IGNITE</span><span>ПОЧАТОК ХОДУ</span></div><div style="display:flex;align-items:center;justify-content:space-between;gap:8px;margin-top:6px"><b style="font:14px/1.25 Georgia,serif;overflow-wrap:anywhere">🔥 ${esc(tokenDoc?.name ?? actor.name)}</b><span style="font-size:21px;line-height:1.1">${anchor.outerHTML}</span></div><div style="font-size:10px;color:#ffb86b;margin-top:4px">${stacks}d4 вогню · Ігнор опору вогню</div><div data-fantik-damage style="margin-top:8px"></div></section>`;

        await ChatMessage.create({
            speaker: ChatMessage.getSpeaker({actor, ...(tokenDoc ? {token: tokenDoc, scene: tokenDoc.parent} : {})}),
            content,
            rolls: [roll],
            whisper,
            blind,
            type: 'damage',
            system: {targets: targetDesc},
            flags: {
                'dice-so-nice': {skip: true},
                [MODULE_ID]: {
                    ...(targetDesc.length ? {spellCard: {version: 2, targets: targetDesc, damage: true}} : {}),
                    hotStreakTick: {stacks, total: roll.total, actor: actor.uuid, casterUuid: meta.casterUuid ?? null}
                }
            }
        });
    } catch (error) {
        console.error(`${MODULE_ID} | hotStreak: turn damage failed`, error);
    }
}

export const hotStreak = {
    id: 'hot-streak',
    name: 'Hot Streak',
    description: 'Passive automation for the Hot Streak feat (Fire Mastery & Ignite). Fire damage from any spell cast by a creature with Hot Streak automatically ignores Fire Resistance, stacks a visible "Горіння · Nd4" Burning effect with a numbered flame icon and edge fire-ring VFX when damage is applied, and rolls start-of-turn Burning damage automatically on the GM client.',
    version: '1.0.0',
    match: {
        itemNames: ['Hot Streak', 'Гаряча серія']
    },
    events: [],
    init() {
        Hooks.on('dnd5e.preCalculateDamage', onPreCalculateDamage);
        Hooks.on('dnd5e.applyDamage', onApplyDamage);
        Hooks.on('deleteActiveEffect', onDeleteEffect);
        Hooks.on('combatTurnChange', onCombatTurnChange);
    }
};
