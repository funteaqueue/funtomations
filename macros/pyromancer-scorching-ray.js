// Pyromancer Scorching Ray v1.0 · Foundry 14 / dnd5e 6.x
// Scorching Ray + Enspelled Staff (Lvl 3) + Quickened Spell + Spellfire Burst + Hot Streak (Ignite & Fire Mastery) + Elven Accuracy.
// Standalone macro (does not modify fantik-automations); optional Fantik API 4+ native Apply & applyEffectToActor; concurrent DSN; safe Sequencer/JB2A VFX.
const PYRO_LOCK = Symbol.for('fantik.pyromancer.scorchingRay');
if (globalThis[PYRO_LOCK]) {
  if (globalThis[PYRO_LOCK].phase === 'plan' && typeof globalThis[PYRO_LOCK].cancel === 'function') {
    globalThis[PYRO_LOCK].cancel();
  } else {
    ui.notifications.warn('Піромант: Scorching Ray уже виконується.');
    return;
  }
}
const pyroRun = {stop: false, phase: 'init', cancel: null};
globalThis[PYRO_LOCK] = pyroRun;

const pyroEsc = v => String(v ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const pyroSvgUri = svg => typeof btoa === 'function' ? `data:image/svg+xml;base64,${btoa(svg)}` : `data:image/svg+xml,${encodeURIComponent(svg)}`;
const pyroWithTimeout = (promise, ms) => new Promise((resolve, reject) => {
  const timer = setTimeout(() => resolve('timeout'), ms);
  Promise.resolve(promise).then(v => { clearTimeout(timer); resolve(v); }, e => { clearTimeout(timer); reject(e); });
});

// Pure-vector Solar-Flame crest (~1.3 KB base64).
const PYRO_ART_URI = pyroSvgUri('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 320 76"><defs><radialGradient id="g"><stop stop-color="#ff9340" stop-opacity=".42"/><stop offset=".65" stop-color="#e24322" stop-opacity=".14"/><stop offset="1" stop-color="#e24322" stop-opacity="0"/></radialGradient><linearGradient id="f" x1="0" y1="1" x2="0" y2="0"><stop stop-color="#d9381e"/><stop offset=".55" stop-color="#ff8d3b"/><stop offset="1" stop-color="#fff0b5"/></linearGradient><path id="r" d="M160 38L276 19l-78 19 78 19z"/></defs><ellipse cx="160" cy="38" rx="110" ry="36" fill="url(#g)"/><g fill="url(#f)" opacity=".5"><use href="#r"/><use href="#r" transform="translate(320 0) scale(-1 1)"/></g><path d="M160 8c9 14 21 20 18 35-2 11-10 18-18 23-8-5-16-12-18-23-3-15 9-21 18-35z" fill="url(#f)"/><path d="M160 22c5 8 10 12 8 20-1 6-5 10-8 13-3-3-7-7-8-13-2-8 3-12 8-20z" fill="#fff5cc" opacity=".92"/><g fill="#ffd27d"><circle cx="112" cy="24" r="1.4"/><circle cx="208" cy="26" r="1.6"/><circle cx="126" cy="54" r="1.1"/><circle cx="196" cy="53" r="1.3"/></g></svg>');

const PYRO_CAST_MODES = {
  combo: {label: 'Комбо: Посох + Quickened'},
  staff: {label: 'Посох · 3 р. (4 промені)'},
  slot:  {label: 'Комірка (Scorching Ray)'}
};
const PYRO_BURST_MODES = {
  off:     {label: 'Вимк.', short: 'Вимк.', color: '#b5a89d'},
  fire:    {label: 'Вогонь · 1d4', short: 'Вогонь', color: '#ff964f'},
  radiant: {label: 'Сяйво · 1d4', short: 'Сяйво', color: '#ffe08a'},
  temp:    {label: 'Тимч. ОЗ · 1d4+Хар', short: 'Тимч. ОЗ', color: '#8be0b8'}
};
const PYRO_IGNITE_EFFECT_PREFIX = 'Горіння · ';
const PYRO_HOOK_KEY = Symbol.for('fantik.pyromancer.igniteTurnHook');
const PYRO_DICE_ATK_APPEARANCE = {
  foreground: '#ffcf7a', background: '#261e1c', outline: '#0f0908',
  edge: '#ff6a1a', texture: 'fire', material: 'metal'
};
const PYRO_DICE_FIRE_APPEARANCE = {
  foreground: '#fff1c2', background: '#c93214', outline: '#380904',
  edge: '#ff962e', texture: 'fire', material: 'metal'
};

function pyroIgniteIconUri(stacks) {
  const n = Math.max(1, Math.min(99, Math.floor(Number(stacks) || 1)));
  const fs = n >= 10 ? 27 : 31;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64" viewBox="0 0 64 64"><defs><linearGradient id="g" x1="0" y1="1" x2="0" y2="0"><stop stop-color="#c92a14"/><stop offset=".55" stop-color="#ff7a24"/><stop offset="1" stop-color="#ffe07d"/></linearGradient></defs><rect x="2" y="2" width="60" height="60" rx="14" fill="#1b110d" fill-opacity=".86" stroke="#ff8b3d" stroke-width="2.5"/><path d="M33 7c6 10 17 16 17 29a18 18 0 0 1-36 0c0-8 4-15 9-20-1 5 1 8 3 10 0-8 4-14 7-19z" fill="url(#g)"/><text x="32" y="48" text-anchor="middle" font-family="sans-serif" font-weight="800" font-size="${fs}" fill="#ffffff" stroke="#1b0c06" stroke-width="6" stroke-linejoin="round" paint-order="stroke">${n}</text></svg>`;
  return pyroSvgUri(svg);
}

let pyroUI, pyroVisual, pyroScene, pyroOldTargets = [], pyroTeardown;
let pyroCaster, pyroCasterToken, pyroSpell, pyroActivity, pyroState;
let pyroPrefSave = Promise.resolve();
const pyroPendingMessages = [];
const pyroRecoveryRolls = [];

try {
  const casterChoice = await pyroResolveCaster();
  if (!casterChoice) return;
  ({caster: pyroCaster, token: pyroCasterToken} = casterChoice);
  pyroScene = globalThis.canvas?.ready ? canvas.scene?.id : null;
  pyroOldTargets = [...(game.user.targets ?? [])].map(t => t.id);
  pyroResolveBinding();

  const prefs = pyroLoadPrefs();
  const sources = pyroSources();
  const staffItems = pyroFindStaffItems();
  const spSources = pyroFindSpSources();
  const defaultCastMode = prefs.castMode && Object.hasOwn(PYRO_CAST_MODES, prefs.castMode)
    ? prefs.castMode : (staffItems.length ? 'combo' : 'slot');
  const defaultSlot = pyroDefaultSlotKey();
  const defaultBurst = prefs.burst && Object.hasOwn(PYRO_BURST_MODES, prefs.burst)
    ? prefs.burst : (defaultCastMode === 'combo' ? 'fire' : 'off');
  const hasElvenFeat = pyroDetectElvenAccuracy();

  pyroState = {
    phase: 'plan',
    castMode: defaultCastMode,
    slotKey: defaultSlot.slotKey,
    slotLevel: defaultSlot.level,
    quickened: defaultCastMode === 'combo',
    burst: defaultBurst,
    burstTarget: null,
    attackMode: prefs.attackMode && ['dis','normal','adv'].includes(prefs.attackMode) ? prefs.attackMode : 'adv',
    elvenAccuracy: typeof prefs.elvenAccuracy === 'boolean' ? prefs.elvenAccuracy : hasElvenFeat,
    ability: sources[0]?.value ?? '',
    sources,
    staffItems,
    staffId: staffItems[0]?.id ?? '',
    spSources,
    spSourceId: spSources[0]?.id ?? 'manual',
    manualBonus: '',
    attackAvailable: false,
    consume: false,
    resources: 'none',
    overrideRange: false,
    applyBurning: typeof prefs.applyBurning === 'boolean' ? prefs.applyBurning : true,
    autoBurnTurn: typeof prefs.autoBurnTurn === 'boolean' ? prefs.autoBurnTurn : true,
    effects: typeof prefs.effects === 'boolean' ? prefs.effects : true,
    castId: foundry.utils.randomID(),
    privacy: pyroPrivacy(),
    queue: [],
    hover: null,
    hoverStatus: null,
    committed: false
  };
  pyroState.attackAvailable = !!pyroAttackData();
  pyroState.consume = pyroCanPay().ok;
  pyroRun.phase = 'plan';

  pyroUI = pyroCreateUI();
  pyroRun.cancel = () => { pyroRun.stop = true; pyroUI?.signal({action: 'end'}); };
  try { pyroVisual = pyroCreateVisual(); }
  catch (error) { console.warn('Pyromancer Scorching Ray | Scene overlay unavailable', error); }
  pyroTeardown = Hooks.on('canvasTearDown', () => {
    pyroRun.stop = true;
    void pyroVisual?.destroy();
    pyroUI?.signal({action: 'end'});
  });
  pyroRefresh();

  while (!pyroRun.stop) {
    let choice = await pyroUI.wait();
    if (!choice || choice.action === 'end') break;
    if (choice.action === 'undo') {
      pyroState.queue.pop();
      pyroState.hover = null; pyroState.hoverStatus = null;
      pyroRefresh();
      continue;
    }
    if (choice.action === 'add') {
      if (!pyroRayTargetStatus(choice.target).allowed) continue;
      pyroState.queue.push({target: choice.target, mode: pyroState.attackMode});
      pyroState.hover = null; pyroState.hoverStatus = null;
      pyroRefresh();
      if (pyroState.queue.length < pyroTotalRays()) continue;
      choice = {action: 'launch'};
    }
    if (choice.action === 'setBurstTarget') {
      const tok = choice.target;
      if (pyroState.burst === 'off') {
        pyroUI.hint('Увімкни Spellfire Burst, щоб обрати ціль ✦.');
        continue;
      }
      if (pyroState.burstTarget && pyroIdentity(pyroState.burstTarget) === pyroIdentity(tok)) {
        pyroState.burstTarget = null;
      } else {
        const st = pyroBurstTargetStatus(tok);
        if (!st.allowed) { pyroUI.hint('Ціль ✦ поза дистанцією Spellfire Burst (30 фт).'); continue; }
        pyroState.burstTarget = tok;
      }
      pyroRefresh();
      continue;
    }
    if (choice.action !== 'launch' && choice.action !== 'untargeted' && choice.action !== 'cardOnly') continue;

    const cardOnly = choice.action === 'cardOnly';
    const untargeted = choice.action === 'untargeted' || cardOnly;
    const attackData = pyroAttackData();
    if (!attackData && !cardOnly) {
      pyroUI.hint('Вкажи джерело заклять або ручний бонус у ⚙.');
      continue;
    }

    pyroState.phase = 'rolling';
    pyroRun.phase = 'rolling';
    pyroRefresh();

    if (!pyroState.committed) {
      if (!await pyroConsume()) {
        pyroState.phase = 'plan';
        pyroRun.phase = 'plan';
        pyroRefresh();
        continue;
      }
      pyroState.committed = true;
    }

    // Resolve final assignments after commit (scene change during consumption falls back to untargeted).
    const sceneAlive = !pyroRun.stop && pyroSceneReady();
    let assignments = [];
    if (!untargeted && sceneAlive) {
      const planRays = pyroRayDescriptors();
      for (let i = 0; i < pyroState.queue.length && i < planRays.length; i++) {
        const q = pyroState.queue[i];
        const live = canvas.tokens.get(q.target.id);
        if (live?.actor && live.isVisible) {
          assignments.push({target: live, mode: q.mode, source: planRays[i].source, label: planRays[i].label});
        }
      }
    }
    if (untargeted || !sceneAlive) {
      pyroState.queue.length = 0;
      pyroState.burstTarget = null;
      await pyroVisual?.clear();
    }

    const burstTarget = untargeted || !sceneAlive ? null : pyroResolveBurstTarget(assignments);
    const totalCount = assignments.length || pyroTotalRays();
    const rayPlan = assignments.length
      ? assignments
      : pyroRayDescriptors().slice(0, totalCount).map(r => ({target: null, mode: pyroState.attackMode, source: r.source, label: r.label}));

    if (cardOnly) {
      await pyroPublish({rays: [], burstResult: null, igniteMap: new Map(), cardOnly: true});
      break;
    }

    if (assignments.length) {
      const uniqueIds = [...new Set(assignments.map(a => a.target.id))];
      pyroSetTargets(uniqueIds);
    }

    // Play visual volley concurrently with dice so the feel is snappy (never blocks dice/card on failure).
    const vfxPromise = (!untargeted && sceneAlive)
      ? pyroVisual?.fireVolley(pyroCasterToken, assignments, pyroState.burst, burstTarget)
      : Promise.resolve();

    // Evaluate all attacks and damage rolls, respecting interactive vs standard DSN.
    const Damage = CONFIG.Dice?.DamageRoll ?? Roll;
    const critOpts = {
      multiplyNumeric: pyroSetting('dnd5e', 'criticalDamageModifiers', false),
      powerfulCritical: pyroSetting('dnd5e', 'criticalDamageMaxDice', false),
      bonusDamage: pyroActivity?.damage?.critical?.bonus ?? ''
    };
    const evalRayDamage = crit => new Damage(`${2 * (Damage === Roll && crit ? 2 : 1)}d6`, {}, {
      type: 'fire', properties: ['mgc'], isCritical: crit, critical: critOpts
    }).evaluate();

    const rayResults = [];
    const interactive = pyroIsInteractiveDSN();

    if (interactive) {
      // Interactive physical throws: resolve attacks first so actual natural 20s double damage dice.
      const attackRolls = [];
      for (let i = 0; i < rayPlan.length; i++) {
        const atk = await pyroEvaluateAttack(attackData, rayPlan[i].mode);
        pyroRecoveryRolls.push(atk);
        attackRolls.push(atk);
      }
      const resolvedAttacks = await pyroResolveDiceBatch(attackRolls, rayPlan.map((r, i) => `Промінь ${i + 1} · Атака`));
      const damageRolls = [];
      for (let i = 0; i < rayPlan.length; i++) {
        const atk = resolvedAttacks[i];
        const natural = pyroNatural(atk);
        const critical = atk.isCritical ?? (natural >= attackData.critical);
        const dmg = await evalRayDamage(critical);
        pyroRecoveryRolls.push(dmg);
        damageRolls.push(dmg);
        rayResults.push({id: `r${i + 1}`, index: i + 1, ...rayPlan[i], attack: atk, damage: dmg, natural, critical, hit: true});
      }
      const resolvedDamages = await pyroResolveDiceBatch(damageRolls, rayPlan.map((r, i) => `Промінь ${i + 1} · Шкода`));
      for (let i = 0; i < rayResults.length; i++) rayResults[i].damage = resolvedDamages[i];
    } else {
      const allBatch = [];
      for (let i = 0; i < rayPlan.length; i++) {
        const atk = await pyroEvaluateAttack(attackData, rayPlan[i].mode);
        const natural = pyroNatural(atk);
        const critical = atk.isCritical ?? (natural >= attackData.critical);
        const dmg = await evalRayDamage(critical);
        pyroRecoveryRolls.push(atk, dmg);
        allBatch.push(atk, dmg);
        rayResults.push({id: `r${i + 1}`, index: i + 1, ...rayPlan[i], attack: atk, damage: dmg, natural, critical, hit: true});
      }
      // Spellfire Burst roll evaluated and batched concurrently with rays!
      const burstResult = await pyroEvalBurst(burstTarget, Damage);
      if (burstResult?.roll) {
        pyroRecoveryRolls.push(burstResult.roll);
        allBatch.push(burstResult.roll);
      }
      await pyroResolveDiceBatch(allBatch);
      await pyroWithTimeout(vfxPromise, 2500);
      await pyroFinalizeAndPublish(rayResults, burstResult);
      break;
    }

    // Interactive path Spellfire Burst + publish
    const burstResult = await pyroEvalBurst(burstTarget, Damage);
    if (burstResult?.roll) {
      pyroRecoveryRolls.push(burstResult.roll);
      [burstResult.roll] = await pyroResolveDiceBatch([burstResult.roll], ['Spellfire Burst']);
    }
    await pyroWithTimeout(vfxPromise, 2500);
    await pyroFinalizeAndPublish(rayResults, burstResult);
    break;
  }
} catch (error) {
  console.error('Pyromancer Scorching Ray', error);
  ui.notifications.error(`Scorching Ray: ${error.message ?? error}`);
  if (pyroRecoveryRolls.length && !error.pyroDeliveryCancelled) {
    try {
      await pyroSend(() => ({
        speaker: pyroSpeaker(),
        rolls: [...pyroRecoveryRolls],
        ...pyroState.privacy,
        content: '<p>Scorching Ray · збережені кидки</p>',
        flags: {'dice-so-nice': {skip: true}}
      }));
    } catch (saveError) { console.error('Pyromancer Scorching Ray | Unpublished rolls', pyroRecoveryRolls, saveError); }
  }
} finally {
  try {
    try { pyroUI?.destroy(); } catch (e) { console.warn(e); }
    try { await pyroWithTimeout(pyroVisual?.destroy(), 1200); } catch (e) { console.warn(e); }
    try { if (pyroTeardown != null) Hooks.off('canvasTearDown', pyroTeardown); } catch {}
    try { if (pyroSceneReady()) pyroSetTargets(pyroOldTargets.filter(id => canvas.tokens.get(id))); } catch {}
    for (const pending of pyroPendingMessages.splice(0)) { try { await pyroWithTimeout(pending.delete(), 1500); } catch {} }
    try { await pyroWithTimeout(pyroPrefSave, 1500); } catch {}
  } finally {
    if (globalThis[PYRO_LOCK] === pyroRun) delete globalThis[PYRO_LOCK];
  }
}

/* ---------------- Finalize Ignite + Publish ---------------- */

async function pyroEvalBurst(burstTarget, Damage) {
  if (pyroState.burst === 'off') return null;
  if (pyroState.burst === 'temp') {
    const chaMod = Number(pyroCaster?.system?.abilities?.cha?.mod ?? 0);
    const modStr = chaMod >= 0 ? `+ ${chaMod}` : `- ${Math.abs(chaMod)}`;
    const roll = await new Damage(`1d4 ${modStr}`, {}, {type: 'temphp', properties: ['mgc']}).evaluate();
    return {mode: 'temp', target: burstTarget, roll};
  }
  const type = pyroState.burst === 'radiant' ? 'radiant' : 'fire';
  const roll = await new Damage('1d4', {}, {type, properties: ['mgc']}).evaluate();
  return {mode: pyroState.burst, target: burstTarget, roll};
}

async function pyroResolveHits(rayResults) {
  const targeted = rayResults.filter(r => r.target?.document?.uuid);
  if (!targeted.length) return;
  const mod = game.modules.get('fantik-automations');
  const checkFn = mod?.active && typeof mod.api?.spellCards?.checkHits === 'function' ? mod.api.spellCards.checkHits : null;
  let results = null;
  if (checkFn && pyroCaster?.uuid && pyroScene) {
    try {
      const payload = targeted.map(r => ({
        targetUuid: r.target.document.uuid,
        total: r.attack.total,
        natural: r.natural,
        critical: !!r.critical
      }));
      const res = await pyroWithTimeout(checkFn({attacks: payload, actorUuid: pyroCaster.uuid, sceneId: pyroScene}), 4000);
      if (Array.isArray(res) && res.length === targeted.length) results = res;
    } catch (err) {
      console.warn('Pyromancer Scorching Ray | checkHits fallback', err);
    }
  }
  for (let i = 0; i < targeted.length; i++) {
    const r = targeted[i];
    if (results && typeof results[i] === 'boolean') {
      r.hit = results[i];
    } else if (r.natural === 1) {
      r.hit = false;
    } else if (r.critical || r.natural === 20) {
      r.hit = true;
    } else {
      const rawAC = r.target.actor?.system?.attributes?.ac?.value;
      const ac = rawAC == null ? NaN : Number(rawAC);
      r.hit = Number.isFinite(ac) ? Number(r.attack.total) >= ac : true;
    }
  }
}

function pyroManagedByHotStreak() {
  const mod = game.modules.get('fantik-automations');
  if (!mod?.active || !mod.api?.registry?.isEnabled?.('hot-streak')) return false;
  if (!pyroCaster?.items) return false;
  return Array.from(pyroCaster.items).some(i => /hot\s*streak|гаряча\s*серія/i.test(String(i.name ?? '')) || i.system?.identifier === 'hot-streak');
}

async function pyroFinalizeAndPublish(rayResults, burstResult) {
  await pyroResolveHits(rayResults);

  // If damaging Spellfire Burst wasn't manually pinned via right-click, attach it to the FIRST actual hit!
  if (burstResult && burstResult.mode !== 'temp' && !pyroState.burstTarget) {
    const firstHitTarget = rayResults.find(r => r.hit !== false && r.target)?.target;
    if (firstHitTarget) burstResult.target = firstHitTarget;
  }

  // Compute Hot Streak · Ignite stacks ONLY for hitting Fire rays (+ Fire Spellfire Burst when at least 1 ray hit).
  const igniteMap = new Map();
  const anyHit = rayResults.some(r => r.hit !== false);
  for (const r of rayResults) {
    if (!r.target?.actor || r.hit === false) continue;
    const key = pyroIdentity(r.target);
    const entry = igniteMap.get(key) ?? {target: r.target, fireHits: 0, prevStacks: pyroReadIgniteStacks(r.target.actor), status: 'none'};
    entry.fireHits += 1;
    igniteMap.set(key, entry);
  }
  if (burstResult?.mode === 'fire' && burstResult.target?.actor && anyHit) {
    const key = pyroIdentity(burstResult.target);
    const entry = igniteMap.get(key) ?? {target: burstResult.target, fireHits: 0, prevStacks: pyroReadIgniteStacks(burstResult.target.actor), status: 'none'};
    entry.fireHits += 1;
    igniteMap.set(key, entry);
  }
  for (const entry of igniteMap.values()) {
    entry.newStacks = entry.prevStacks + entry.fireHits;
  }

  // When the Hot Streak module automation is active for this caster, it owns Ignite stacking on Apply Damage,
  // fire-ring VFX, and start-of-turn Burning cards — clean up any old macro-session hooks and skip duplication!
  if (pyroManagedByHotStreak()) {
    const prev = globalThis[PYRO_HOOK_KEY];
    if (prev) {
      try { if (prev.turn != null) Hooks.off('combatTurnChange', prev.turn); } catch {}
      try { if (prev.del != null) Hooks.off('deleteActiveEffect', prev.del); } catch {}
      try { if (prev.hits != null) Hooks.off('fantikAutomations.attackHitsChanged', prev.hits); } catch {}
      delete globalThis[PYRO_HOOK_KEY];
    }
    await pyroPublish({rays: rayResults, burstResult, igniteMap, cardOnly: false});
    return;
  }

  // Standalone fallback when Hot Streak automation is disabled/unavailable.
  pyroInstallIgniteHooks();
  const burningJob = pyroApplyIgniteEffects(igniteMap);
  const burnVfxJob = pyroVisual?.igniteEnemies ? pyroVisual.igniteEnemies(igniteMap) : Promise.resolve();
  await pyroPublish({rays: rayResults, burstResult, igniteMap, cardOnly: false});
  await pyroWithTimeout(Promise.allSettled([burningJob, burnVfxJob]), 2200);
}

function pyroInstallIgniteHooks() {
  const prev = globalThis[PYRO_HOOK_KEY];
  if (prev) {
    try { if (prev.turn != null) Hooks.off('combatTurnChange', prev.turn); } catch {}
    try { if (prev.del != null) Hooks.off('deleteActiveEffect', prev.del); } catch {}
    try { if (prev.hits != null) Hooks.off('fantikAutomations.attackHitsChanged', prev.hits); } catch {}
  }
  const firedTurns = new Set();
  const onTurn = async (combat) => {
    try {
      const combatant = combat?.combatant;
      const actor = combatant?.actor;
      if (!actor) return;
      const ef = Array.from(actor.effects ?? []).find(e => !e.disabled && Number(e.flags?.['fantik-automations']?.pyromancerIgnite?.stacks) > 0);
      if (!ef) return;
      const meta = ef.flags['fantik-automations'].pyromancerIgnite;
      if (meta.autoTurn === false) return;
      // Only run on the caster's client (or active GM if caster is offline) to prevent duplicate cards.
      const casterOnline = meta.casterUserId && game.users?.get?.(meta.casterUserId)?.active;
      const isExecutor = casterOnline ? game.user.id === meta.casterUserId : game.users?.activeGM?.id === game.user.id;
      if (!isExecutor) return;
      const turnKey = `${combat.id}:${combat.round}:${combat.turn}:${combatant.id}`;
      if (firedTurns.has(turnKey)) return;
      firedTurns.add(turnKey);
      if (firedTurns.size > 40) firedTurns.delete(firedTurns.values().next().value);

      const stacks = Math.max(1, Math.floor(Number(meta.stacks) || 1));
      const Damage = CONFIG.Dice?.DamageRoll ?? Roll;
      const roll = await new Damage(`${stacks}d4`, {}, {type: 'fire', properties: ['mgc']}).evaluate();
      for (const die of roll.dice ?? []) {
        die.options = {...(die.options ?? {}), appearance: PYRO_DICE_FIRE_APPEARANCE};
      }
      const privacy = {};
      ChatMessage.applyMode(privacy);
      const whisper = privacy.whisper ?? [];
      const blind = !!privacy.blind;
      const publicRoll = !blind && !whisper.length;
      const viewers = publicRoll ? null : [...new Set([...whisper.map(u => u.id ?? u), ...(!blind ? [game.user.id] : [])])];
      const maySee = !blind || whisper.some(u => (u.id ?? u) === game.user.id);

      if (game.modules.get('dice-so-nice')?.active && game.dice3d?.showForRoll && (publicRoll || viewers.length)) {
        try { await pyroWithTimeout(game.dice3d.showForRoll(roll, game.user, true, viewers, !maySee), 8000); }
        catch (err) { console.warn('Pyromancer Ignite | DSN unavailable', err); }
      }

      const tokenDoc = combatant.token ?? (meta.tokenUuid ? (typeof fromUuidSync === 'function' ? fromUuidSync(meta.tokenUuid) : null) : null);
      const targetDesc = tokenDoc?.uuid && actor.uuid
        ? [{token: tokenDoc.uuid, actor: actor.uuid, name: tokenDoc.name ?? actor.name, img: tokenDoc.texture?.src ?? ''}]
        : [];
      const native = game.modules.get('fantik-automations')?.active
        && Number(game.modules.get('fantik-automations').api?.spellCards?.version) >= 4;
      const useFantik = native && targetDesc.length > 0;
      const anchor = roll.toAnchor({
        classes: ['inline-dsn-hidden'],
        dataset: {tooltipHtml: pyroTooltip(roll)},
        attrs: {style: 'display:inline-flex;align-items:center;gap:5px;color:#ff9d57;background:none;border:0;padding:0;font-weight:700'}
      });
      anchor.innerHTML = `<i class="fas fa-dice-d4" aria-hidden="true" style="font-size:15px;color:#ffd27d;line-height:1"></i><span>${pyroEsc(roll.total)}</span>`;
      const content = `<section class="fantik-spell-card" style="box-sizing:border-box;overflow:hidden;background:#1f1b1a;color:#f7ede2;border:1px solid #8c5334;border-radius:9px;padding:10px;font:12px/1.4 sans-serif"><div style="display:flex;justify-content:space-between;gap:6px;color:#d9a477;font-size:9px;letter-spacing:.9px"><span>HOT STREAK · IGNITE</span><span>ПОЧАТОК ХОДУ</span></div><div style="display:flex;align-items:center;justify-content:space-between;gap:8px;margin-top:6px"><b style="font:14px/1.25 Georgia,serif;overflow-wrap:anywhere">🔥 ${pyroEsc(tokenDoc?.name ?? actor.name)}</b><span style="font-size:21px;line-height:1.1">${anchor.outerHTML}</span></div><div style="font-size:10px;color:#ffb86b;margin-top:4px">${stacks}d4 вогню · Ігнор опору вогню</div><div data-fantik-damage style="margin-top:8px"></div></section>`;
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
          ...(useFantik ? {'fantik-automations': {spellCard: {version: 2, targets: targetDesc, damage: true}}} : {}),
          world: {fantikPyroIgniteTick: {stacks, total: roll.total, actor: actor.uuid}}
        }
      });
    } catch (error) {
      console.error('Pyromancer Ignite | Turn damage failed', error);
    }
  };
  const refreshing = new Map();
  const onDelete = (effect) => {
    try {
      const meta = effect?.flags?.['fantik-automations']?.pyromancerIgnite;
      if (!meta || typeof Sequencer === 'undefined') return;
      const burnName = meta.burnVfxName;
      if (!burnName) return;
      if ((refreshing.get(burnName) ?? 0) > Date.now()) return;
      const stillBurning = Array.from(effect.parent?.effects ?? []).some(e => e.id !== effect.id && !e.disabled && e.flags?.['fantik-automations']?.pyromancerIgnite);
      if (stillBurning) return;
      void Sequencer.EffectManager.endEffects({name: burnName, ...(meta.sceneId ? {sceneId: meta.sceneId} : {})});
    } catch {}
  };
  let hitsSyncQueue = Promise.resolve();
  const onHitsChanged = (message, {hitCount} = {}) => {
    hitsSyncQueue = hitsSyncQueue.then(async () => {
      try {
        const mod = game.modules.get('fantik-automations');
        if (mod?.active && mod.api?.registry?.isEnabled?.('hot-streak')) return;
        const meta = message?.flags?.world?.fantikPyroCast;
        if (!meta?.targetUuid || !meta.applyBurning) return;
        const applyFn = mod?.active ? mod.api?.utils?.applyEffectToActor : null;
        const deleteFn = mod?.active ? mod.api?.utils?.deleteDocument : null;
        if (typeof applyFn !== 'function') return;
        const tokenDoc = typeof fromUuidSync === 'function' ? fromUuidSync(meta.targetUuid) : null;
        const actor = tokenDoc?.actor;
        if (!actor) return;
        const newFireHits = Number(hitCount || 0) + (meta.burstIsFire && hitCount > 0 ? 1 : 0);
        const newStacks = Math.max(0, Number(meta.prevStacks || 0) + newFireHits);
        const burnVfxName = `fantik-pyro-burn-${meta.targetUuid}`;
        const oldEffects = Array.from(actor.effects ?? []).filter(
          ef => ef.flags?.['fantik-automations']?.pyromancerIgnite || ef.flags?.['fantik-automations']?.hotStreakIgnite
        );
        if (newStacks > 0) {
          if (oldEffects.length) refreshing.set(burnVfxName, Date.now() + 2500);
          if (typeof deleteFn === 'function') for (const ef of oldEffects) { try { await deleteFn(ef); } catch {} }
          await applyFn(actor, {
            name: `${PYRO_IGNITE_EFFECT_PREFIX}${newStacks}d4`,
            img: pyroIgniteIconUri(newStacks),
            statuses: ['burning'],
            duration: {rounds: 100},
            description: `<p>Hot Streak · Ignite: <b>${newStacks}d4</b> шкоди вогнем на початку ходу (дія, щоб загасити).</p>`,
            flags: {
              'fantik-automations': {
                pyromancerIgnite: {
                  stacks: newStacks,
                  castId: meta.castId,
                  casterUserId: meta.casterUserId ?? game.user.id,
                  tokenUuid: meta.targetUuid,
                  sceneId: meta.sceneId ?? null,
                  burnVfxName,
                  autoTurn: meta.autoBurnTurn !== false
                }
              }
            }
          });
        } else if (typeof deleteFn === 'function') {
          for (const ef of oldEffects) { try { await deleteFn(ef); } catch {} }
        }
      } catch (err) {
        console.warn('Pyromancer Ignite | Hit toggle sync failed', err);
      }
    });
  };
  globalThis[PYRO_HOOK_KEY] = {
    turn: Hooks.on('combatTurnChange', onTurn),
    del: Hooks.on('deleteActiveEffect', onDelete),
    hits: Hooks.on('fantikAutomations.attackHitsChanged', onHitsChanged),
    markRefreshing: (burnName, ms = 2500) => refreshing.set(burnName, Date.now() + ms)
  };
}

function pyroReadIgniteStacks(actor) {
  const effects = Array.from(actor?.effects ?? []);
  let best = 0;
  for (const ef of effects) {
    if (ef.disabled) continue;
    const hsStacks = Number(ef.flags?.['fantik-automations']?.hotStreakIgnite?.stacks);
    if (Number.isFinite(hsStacks) && hsStacks > best) { best = hsStacks; continue; }
    const flagStacks = Number(ef.flags?.['fantik-automations']?.pyromancerIgnite?.stacks);
    if (Number.isFinite(flagStacks) && flagStacks > best) { best = flagStacks; continue; }
    const hasBurning = ef.statuses?.has?.('burning') || (Array.isArray(ef.statuses) && ef.statuses.includes('burning'))
      || /^(burning|горіння)/i.test(String(ef.name ?? ''));
    if (hasBurning && best < 1) best = 1;
  }
  return best;
}

async function pyroApplyIgniteEffects(igniteMap) {
  if (!pyroState.applyBurning || !igniteMap.size) return;
  const mod = game.modules.get('fantik-automations');
  const applyFn = mod?.active ? mod.api?.utils?.applyEffectToActor : null;
  const deleteFn = mod?.active ? mod.api?.utils?.deleteDocument : null;
  if (typeof applyFn !== 'function') return;
  const jobs = [];
  for (const entry of igniteMap.values()) {
    if (!entry.target?.actor || entry.fireHits < 1) continue;
    const actor = entry.target.actor;
    const tokenUuid = entry.target.document?.uuid ?? entry.target.id;
    const burnVfxName = `fantik-pyro-burn-${tokenUuid}`;
    const effectData = {
      name: `${PYRO_IGNITE_EFFECT_PREFIX}${entry.newStacks}d4`,
      img: pyroIgniteIconUri(entry.newStacks),
      statuses: ['burning'],
      duration: {rounds: 100},
      description: `<p>Hot Streak · Ignite: <b>${entry.newStacks}d4</b> шкоди вогнем на початку ходу (дія, щоб загасити).</p>`,
      flags: {
        'fantik-automations': {
          pyromancerIgnite: {
            stacks: entry.newStacks,
            castId: pyroState.castId,
            casterUserId: game.user.id,
            tokenUuid,
            sceneId: pyroScene,
            burnVfxName,
            autoTurn: !!pyroState.autoBurnTurn
          }
        }
      }
    };
    jobs.push((async () => {
      try {
        // Delete any older differently-named Ignite effect so changing "Горіння · 2d4" -> "Горіння · 6d4" never duplicates.
        if (typeof deleteFn === 'function') {
          const oldEffects = Array.from(actor.effects ?? []).filter(ef => ef.flags?.['fantik-automations']?.pyromancerIgnite || ef.flags?.['fantik-automations']?.hotStreakIgnite);
          if (oldEffects.length) globalThis[PYRO_HOOK_KEY]?.markRefreshing?.(burnVfxName, 2500);
          for (const oldEf of oldEffects) {
            try { await deleteFn(oldEf); } catch {}
          }
        }
        const res = await applyFn(actor, effectData);
        entry.status = res || 'none';
      } catch (err) {
        console.warn('Pyromancer Scorching Ray | Burning effect failed', err);
        entry.status = 'none';
      }
    })());
  }
  await Promise.allSettled(jobs);
}

/* ---------------- Preferences & Helpers ---------------- */

function pyroLoadPrefs() {
  try {
    const raw = game.user.getFlag?.('world', 'fantikPyroPrefs');
    return raw && typeof raw === 'object' ? raw : {};
  } catch { return {}; }
}
function pyroSavePrefs() {
  const compact = {
    castMode: pyroState.castMode,
    burst: pyroState.burst,
    attackMode: pyroState.attackMode,
    elvenAccuracy: !!pyroState.elvenAccuracy,
    applyBurning: !!pyroState.applyBurning,
    autoBurnTurn: !!pyroState.autoBurnTurn,
    effects: !!pyroState.effects
  };
  pyroPrefSave = pyroPrefSave
    .then(() => game.user.setFlag('world', 'fantikPyroPrefs', compact))
    .catch(err => console.warn('Pyromancer Scorching Ray | Prefs save failed', err));
}
function pyroSetting(ns, key, fb) { try { return game.settings.get(ns, key) ?? fb; } catch { return fb; } }
function pyroSceneReady() { return !!(pyroScene && globalThis.canvas?.ready && canvas.scene?.id === pyroScene); }
function pyroSetTargets(ids) { if (pyroSceneReady()) { try { canvas.tokens.setTargets(ids, {mode: 'replace'}); } catch (e) { console.warn('Pyromancer | Targets', e); } } }
function pyroRetained(r) { return r.active !== false && !r.discarded; }
function pyroNatural(roll) { return roll.dice.find(d => d.faces === 20)?.results.find(pyroRetained)?.result; }
function pyroIdentity(t) { return t?.document?.uuid ?? t?.id ?? ''; }
function pyroPrivacy() {
  const data = {};
  ChatMessage.applyMode(data);
  return {whisper: data.whisper ?? [], blind: !!data.blind};
}
function pyroMaySee() { return !pyroState.privacy.blind || pyroState.privacy.whisper.some(u => (u.id ?? u) === game.user.id); }
function pyroSpeaker() {
  return ChatMessage.getSpeaker(pyroCaster ? {
    actor: pyroCaster,
    ...(pyroCasterToken ? {token: pyroCasterToken.document, scene: pyroCasterToken.document.parent} : {})
  } : {alias: game.user.name});
}

/* ---------------- Caster, Items & Resources ---------------- */

async function pyroResolveCaster() {
  const controlled = (globalThis.canvas?.tokens?.controlled ?? []).filter(t => t.actor);
  if (controlled.length === 1) return {caster: controlled[0].actor, token: controlled[0]};
  if (controlled.length > 1) {
    const selected = await foundry.applications.api.DialogV2.wait({
      window: {title: 'Scorching Ray · заклинач'},
      content: `<select name="caster">${controlled.map((t, i) => `<option value="${i}">${pyroEsc(t.name)}</option>`).join('')}<option value="manual">Без персонажа</option></select>`,
      buttons: [
        {action: 'choose', label: 'Обрати', default: true, callback: (_e, b) => b.form.elements.caster.value},
        {action: 'cancel', label: 'Скасувати', callback: () => null}
      ],
      rejectClose: false
    });
    if (selected == null) return null;
    const t = controlled[Number(selected)];
    return selected === 'manual' ? {caster: null, token: null} : {caster: t.actor, token: t};
  }
  const caster = game.user.character ?? null;
  if (!caster) return {caster: null, token: null};
  const active = (caster.getActiveTokens?.(true, false) ?? []).filter(t => t.isVisible);
  if (active.length) return {caster, token: active[0]};
  const tokens = (globalThis.canvas?.tokens?.placeables ?? []).filter(
    t => t.isVisible && (t.actor === caster || t.actor?.id === caster.id || t.document?.actorId === caster.id)
  );
  return {caster, token: tokens[0] ?? null};
}

function pyroResolveBinding() {
  if (!pyroCaster) return;
  const supplied = typeof item !== 'undefined' ? item : (typeof scope !== 'undefined' ? scope?.item : null);
  const suppliedAct = typeof activity !== 'undefined' ? activity : (typeof scope !== 'undefined' ? scope?.activity : null);
  const matches = Array.from(pyroCaster.items ?? []).filter(i => i.system?.identifier === 'scorching-ray'
    || /^(scorching ray|палючий промінь|обпікаючий промінь)$/i.test(i.name));
  pyroSpell = supplied?.actor?.uuid === pyroCaster.uuid ? supplied : matches.length === 1 ? matches[0] : null;
  const acts = Array.from(pyroSpell?.system?.activities?.values?.() ?? []);
  const attacks = acts.filter(a => a.type === 'attack');
  pyroActivity = suppliedAct?.item?.uuid === pyroSpell?.uuid && suppliedAct?.actor?.uuid === pyroCaster.uuid
    ? suppliedAct : attacks.length === 1 ? attacks[0] : null;
}

function pyroDetectElvenAccuracy() {
  if (!pyroCaster) return true;
  if (pyroCaster.getFlag?.('dnd5e', 'elvenAccuracy')) return true;
  return Array.from(pyroCaster.items ?? []).some(i => /elven accuracy|ельфійська точність/i.test(i.name ?? ''));
}

function pyroSources() {
  if (!pyroCaster) return [];
  const explicit = pyroActivity?.attack?.ability || pyroSpell?.system?.ability;
  const keys = new Set();
  if (explicit && pyroCaster.system?.abilities?.[explicit]) keys.add(explicit);
  else {
    const configured = pyroCaster.system?.attributes?.spellcasting;
    if (configured) keys.add(configured);
    for (const cls of Object.values(pyroCaster.spellcastingClasses ?? {})) {
      const key = cls.spellcasting?.ability ?? cls.system?.spellcasting?.ability;
      if (key) keys.add(key);
    }
  }
  const labels = {cha:'Харизма', int:'Інтелект', wis:'Мудрість', str:'Сила', dex:'Спритність', con:'Статура'};
  return [...keys].filter(k => pyroCaster.system?.abilities?.[k]).map(value => ({value, label: labels[value] ?? value}));
}

function pyroFindStaffItems() {
  if (!pyroCaster) return [];
  const items = Array.from(pyroCaster.items ?? []);
  const scored = [];
  for (const it of items) {
    const name = String(it.name ?? '');
    const id = String(it.system?.identifier ?? '');
    const hasUses = Number(it.system?.uses?.max) > 0 || Number(it.system?.uses?.value) > 0;
    if (/enspelled.*staff|зачарован\S*\s+посох/i.test(name) || /enspelled-staff/i.test(id)) {
      scored.push({item: it, score: 3});
    } else if (hasUses && /staff|посох/i.test(name)) {
      scored.push({item: it, score: 1});
    }
  }
  scored.sort((a, b) => b.score - a.score);
  return scored.map(s => ({id: s.item.id, label: s.item.name}));
}

function pyroFindSpSources() {
  if (!pyroCaster) return [];
  const out = [];
  for (const it of Array.from(pyroCaster.items ?? [])) {
    const name = String(it.name ?? '');
    const id = String(it.system?.identifier ?? '');
    const hasUses = Number(it.system?.uses?.max) > 0 || Number(it.system?.uses?.value) > 0 || Number(it.system?.uses?.spent) > 0;
    if (hasUses && (/font of magic|sorcery points?|очки чародійства|джерело магії/i.test(name) || /font-of-magic|sorcery-points/i.test(id))) {
      out.push({id: `item:${it.id}`, label: it.name});
    }
  }
  for (const key of ['primary', 'secondary', 'tertiary']) {
    const res = pyroCaster.system?.resources?.[key];
    if (res && /sorcery|sp|чарод/i.test(String(res.label ?? ''))) {
      out.push({id: `res:${key}`, label: res.label || key});
    }
  }
  return out;
}

function pyroDefaultSlotKey() {
  const spells = pyroCaster?.system?.spells ?? {};
  for (let lvl = 2; lvl <= 9; lvl++) {
    if (Number(spells[`spell${lvl}`]?.value) > 0) return {slotKey: `spell${lvl}`, level: lvl};
  }
  if (spells.pact && Number(spells.pact.level) >= 2 && Number(spells.pact.value) > 0) {
    return {slotKey: 'pact', level: Math.max(2, Math.min(9, Number(spells.pact.level) || 2))};
  }
  return {slotKey: 'spell2', level: 2};
}

function pyroRayDescriptors() {
  const out = [];
  if (pyroState.castMode === 'combo' || pyroState.castMode === 'staff') {
    for (let i = 1; i <= 4; i++) out.push({source: 'staff', label: `Посох #${i}`});
  }
  if (pyroState.castMode === 'combo' || pyroState.castMode === 'slot') {
    const count = Math.max(3, pyroState.slotLevel + 1);
    const prefix = pyroState.castMode === 'combo' ? 'Quickened' : 'Комірка';
    for (let i = 1; i <= count; i++) out.push({source: 'slot', label: `${prefix} #${i}`});
  }
  return out;
}
function pyroTotalRays() { return pyroRayDescriptors().length; }

function pyroUsesInfo(itemDoc) {
  if (!itemDoc) return {ok: false, available: 0, spent: 0};
  const max = Number(itemDoc.system?.uses?.max);
  const spent = Number(itemDoc.system?.uses?.spent ?? 0);
  const val = Number.isFinite(Number(itemDoc.system?.uses?.value))
    ? Number(itemDoc.system.uses.value)
    : (Number.isFinite(max) ? Math.max(0, max - spent) : 0);
  return {ok: true, available: Number.isFinite(val) ? val : 0, spent: Number.isFinite(spent) ? spent : 0, max: Number.isFinite(max) ? max : 0};
}

function pyroSpInfo() {
  if (!pyroCaster || !pyroState.spSourceId || pyroState.spSourceId === 'manual') return {ok: false, available: 0};
  if (pyroState.spSourceId.startsWith('item:')) {
    const it = pyroCaster.items?.get?.(pyroState.spSourceId.slice(5));
    if (!it) return {ok: false, available: 0};
    return {...pyroUsesInfo(it), kind: 'item', target: it};
  }
  if (pyroState.spSourceId.startsWith('res:')) {
    const key = pyroState.spSourceId.slice(4);
    const res = pyroCaster.system?.resources?.[key];
    if (!res) return {ok: false, available: 0};
    return {ok: true, available: Number(res.value) || 0, kind: 'resource', key, target: res};
  }
  return {ok: false, available: 0};
}

function pyroResourcePlan() {
  const needStaff = pyroState.castMode === 'combo' || pyroState.castMode === 'staff' ? 1 : 0;
  const needSlot = pyroState.castMode === 'combo' || pyroState.castMode === 'slot' ? pyroState.slotKey : null;
  const needSp = (pyroState.castMode === 'combo' || pyroState.quickened) ? 2 : 0;
  return {needStaff, needSlot, needSp, hasCost: needStaff > 0 || !!needSlot || needSp > 0};
}

function pyroCanPay() {
  const plan = pyroResourcePlan();
  if (!plan.hasCost) return {hasCost: false, ok: false, reason: 'Без витрат', summary: ''};
  if (!pyroCaster?.isOwner) return {hasCost: true, ok: false, reason: 'Немає доступу до ресурсів персонажа', summary: ''};
  const issues = [];
  const parts = [];
  if (plan.needStaff) {
    const staff = pyroCaster.items?.get?.(pyroState.staffId);
    const info = pyroUsesInfo(staff);
    if (!staff) issues.push('Посох не знайдено');
    else if (info.available < 1) issues.push(`Посох: 0/${info.max}`);
    parts.push(`Посох: 1/${info.available}`);
  }
  if (plan.needSlot) {
    const avail = Number(pyroCaster.system?.spells?.[plan.needSlot]?.value);
    const lbl = plan.needSlot === 'pact' ? 'Пакт' : `${pyroState.slotLevel} р.`;
    if (!Number.isFinite(avail) || avail < 1) issues.push(`Комірка ${lbl}: 0`);
    parts.push(`${lbl}: 1/${Number.isFinite(avail) ? avail : 0}`);
  }
  if (plan.needSp) {
    const sp = pyroSpInfo();
    if (!sp.ok) issues.push(`SP: джерело не знайдено (потрібно ${plan.needSp})`);
    else if (sp.available < plan.needSp) issues.push(`SP: ${sp.available}/${plan.needSp}`);
    parts.push(`SP: ${plan.needSp}/${sp.ok ? sp.available : 0}`);
  }
  return {hasCost: true, ok: !issues.length, reason: issues.join(' · '), summary: parts.join(' · ')};
}

async function pyroConsume() {
  const plan = pyroResourcePlan();
  if (!pyroState.consume || !plan.hasCost) { pyroState.resources = 'none'; return true; }
  let attempted = false;
  try {
    const check = pyroCanPay();
    if (!check.ok) throw new Error(check.reason || 'Недостатньо ресурсів для списання.');
    const actorPatch = {};
    if (plan.needSlot) {
      const avail = Number(pyroCaster.system.spells[plan.needSlot].value);
      actorPatch[`system.spells.${plan.needSlot}.value`] = Math.max(0, avail - 1);
    }
    const itemUpdates = [];
    if (plan.needStaff) {
      const staff = pyroCaster.items.get(pyroState.staffId);
      const info = pyroUsesInfo(staff);
      itemUpdates.push({item: staff, patch: {'system.uses.spent': info.spent + 1}, label: 'заряду посоха'});
    }
    if (plan.needSp) {
      const sp = pyroSpInfo();
      if (sp.kind === 'resource') {
        actorPatch[`system.resources.${sp.key}.value`] = Math.max(0, sp.available - plan.needSp);
      } else if (sp.kind === 'item') {
        itemUpdates.push({item: sp.target, patch: {'system.uses.spent': sp.spent + plan.needSp}, label: 'Sorcery Points'});
      }
    }
    attempted = true;
    if (Object.keys(actorPatch).length) {
      const ok = await pyroCaster.update(actorPatch);
      if (!ok) throw new Error('Списання комірки не підтверджено. Перевір ресурси вручну.');
    }
    for (const upd of itemUpdates) {
      const ok = await upd.item.update(upd.patch);
      if (!ok) throw new Error(`Списання ${upd.label} не підтверджено. Перевір ресурси вручну.`);
    }
    pyroState.resources = 'spent';
    return true;
  } catch (error) {
    pyroState.resources = attempted ? 'uncertain' : 'none';
    const keep = await foundry.applications.api.DialogV2.wait({
      window: {title: 'Scorching Ray · ресурси'},
      content: `<p>${pyroEsc(error.message)}</p>`,
      buttons: [
        {action: 'continue', label: 'Кастувати без списання', default: true, callback: () => true},
        {action: 'cancel', label: 'Скасувати', callback: () => false}
      ],
      rejectClose: false
    });
    pyroState.consume = false;
    return !!keep;
  }
}

/* ---------------- Attack Roll & Elven Accuracy ---------------- */

function pyroAttackData() {
  try {
    if (!pyroCaster || !pyroState.sources.length) {
      if (String(pyroState.manualBonus).trim() === '') return null;
      const bonus = Number(pyroState.manualBonus);
      return Number.isSafeInteger(bonus) ? {parts: [String(bonus)], data: {}, options: {}, critical: 20} : null;
    }
    const ability = pyroState.ability;
    if (!ability) return null;
    let data = pyroCaster.getRollData();
    data = {...data, mod: pyroCaster.system.abilities[ability].mod, roll: {type: 'attack', ability, actionType: 'rsak'}};
    const fields = game.dnd5e?.dataModels?.shared?.D20RollModificationField;
    if (!fields?.combineFields) throw new Error('Немає API бонусів атаки');
    const options = fields.combineFields(
      pyroCaster.system,
      [`abilities.${ability}.attack.roll`, 'rolls.attack', 'rolls.attack.rsak'],
      {rules: {category: 'attack', actor: pyroCaster, item: pyroSpell ?? undefined, rollData: data}}
    );
    let parts;
    if (pyroActivity?.getAttackData) ({parts, data} = pyroActivity.getAttackData({ability}));
    else {
      const prof = pyroCaster.system.attributes.prof;
      const proficiency = typeof prof === 'object' ? prof.term : prof;
      if (proficiency == null || !Number.isFinite(Number(data.mod))) throw new Error('Невідомий бонус');
      parts = [String(data.mod), String(proficiency), options.bonus].filter(p => p != null && p !== '');
      pyroCaster.addConditionRollReduction?.(parts, data);
    }
    const critical = Number(pyroActivity?.criticalThreshold ?? pyroCaster.flags?.dnd5e?.spellCriticalThreshold ?? 20);
    return {parts, data, options, critical: Number.isFinite(critical) ? critical : 20};
  } catch (error) {
    console.warn('Pyromancer Scorching Ray | Automatic attack unavailable', error);
    const bonus = String(pyroState.manualBonus).trim();
    return bonus !== '' && Number.isSafeInteger(Number(bonus)) ? {parts: [bonus], data: {}, options: {}, critical: 20} : null;
  }
}

function pyroElvenEligible() {
  return !!pyroState.elvenAccuracy && (!pyroState.ability || ['dex', 'int', 'wis', 'cha'].includes(pyroState.ability));
}

async function pyroEvaluateAttack(info, mode) {
  let {advantage, disadvantage} = info.options;
  if (mode === 'adv') advantage = true;
  else if (mode === 'dis') disadvantage = true;
  const elven = pyroElvenEligible();
  const options = {
    ...info.options,
    advantage: !!advantage,
    disadvantage: !!disadvantage,
    criticalSuccess: info.critical,
    criticalFailure: 1,
    elvenAccuracy: elven
  };
  const D20 = CONFIG.Dice?.D20Roll;
  const formula = ['1d20', ...info.parts].join(' + ');
  if (D20) return new D20(formula, info.data, options).evaluate();
  const die = advantage && !disadvantage ? (elven ? '3d20kh1' : '2d20kh1') : disadvantage && !advantage ? '2d20kl1' : '1d20';
  return new Roll([die, ...info.parts].join(' + '), info.data).evaluate();
}

/* ---------------- Dice So Nice Lifecycle ---------------- */

function pyroIsInteractiveDSN() {
  const dsn = game.modules.get('dice-so-nice');
  if (!dsn?.active || !game.dice3d?.pendingThrows?.shouldStampInteractive) return false;
  const privacy = pyroState.privacy;
  if (privacy.blind || privacy.whisper.length) return false;
  try {
    const probe = new ChatMessage({speaker: pyroSpeaker(), rolls: [], ...privacy});
    return !!game.dice3d.pendingThrows.shouldStampInteractive(probe);
  } catch { return false; }
}

async function pyroResolveDiceBatch(rolls, labels = []) {
  const dsn = game.modules.get('dice-so-nice');
  if (!dsn?.active || !game.dice3d?.showForRoll || !rolls.length) return rolls;
  const privacy = pyroState.privacy;
  const publicRoll = !privacy.blind && !privacy.whisper.length;
  const viewers = publicRoll ? null : [...new Set([...privacy.whisper.map(u => u.id ?? u), ...(!privacy.blind ? [game.user.id] : [])])];
  if (!publicRoll && !viewers.length) return rolls;

  if (publicRoll && pyroIsInteractiveDSN()) {
    const out = [];
    for (let i = 0; i < rolls.length; i++) {
      out.push(await pyroResolveInteractiveDie(rolls[i], labels[i] ?? `Кидок ${i + 1}`));
    }
    return out;
  }

  // Standard 3D dice: merge into Roll.fromTerms batches respecting DSN maxDiceNumber.
  // When total dice exceed maxDiceNumber, run waves sequentially so DSN never drops damage dice from a full tray!
  const batches = pyroMergeDiceBatches(rolls);
  try {
    const deadline = Date.now() + 15000;
    for (const b of batches) {
      const remaining = deadline - Date.now();
      if (remaining <= 0) break;
      await pyroWithTimeout(
        game.dice3d.showForRoll(b, game.user, true, viewers, !pyroMaySee(), null, pyroSpeaker()),
        Math.min(remaining, 8000)
      );
    }
  } catch (error) {
    console.warn('Pyromancer Scorching Ray | Dice So Nice', error);
    ui.notifications.warn('3D-кубики недоступні; кидки збережено.');
  }
  return rolls;
}

async function pyroResolveInteractiveDie(roll, label) {
  const pending = game.dice3d.pendingThrows, privacy = pyroState.privacy;
  const id = foundry.utils.randomID();
  let complete, deleted;
  const wait = new Promise(resolve => { complete = resolve; });
  const hook = Hooks.on('diceSoNiceRollComplete', messageId => { if (messageId === id) complete(); });
  const removed = Hooks.on('deleteChatMessage', message => { if (message.id === id) { deleted = true; complete(); } });
  const teardown = Hooks.on('canvasTearDown', complete);
  try {
    const message = await ChatMessage.create({
      _id: id, speaker: pyroSpeaker(), rolls: [roll], ...privacy,
      content: `<p>Scorching Ray · ${pyroEsc(label)}</p>`
    }, {keepId: true});
    if (!message) throw new Error('Не вдалося створити інтерактивний кидок.');
    pyroPendingMessages.push(message);
    if (message.getFlag('dice-so-nice', 'interactiveThrow')?.state === 'pending' || pending.isPending(id)) {
      const res = await pyroWithTimeout(wait, 45000);
      if (res === 'timeout') ui.notifications.warn('Очікування інтерактивного кидка перевищило час; продовжуємо.');
    } else {
      await pyroWaitQueue(6000);
    }
    if (deleted) { const err = new Error('Кидок видалено.'); err.pyroDeliveryCancelled = true; throw err; }
    return game.messages.get(id)?.rolls[0] ?? message.rolls[0] ?? roll;
  } finally {
    Hooks.off('diceSoNiceRollComplete', hook);
    Hooks.off('deleteChatMessage', removed);
    Hooks.off('canvasTearDown', teardown);
  }
}

function pyroDiceCap() {
  const raw = pyroSetting('dice-so-nice', 'maxDiceNumber', null);
  const value = Number(raw);
  // DSN default maxDiceNumber is typically 20; cap safely so damage dice are never dropped when attacks fill the tray.
  return Number.isFinite(value) && value > 1 ? Math.floor(value) : 20;
}
function pyroMergeDiceBatches(rolls) {
  const cap = pyroDiceCap();
  const fromData = foundry.dice?.terms?.RollTerm?.fromData;
  if (!Roll.fromTerms || !fromData) return rolls;
  const byFaces = new Map();
  for (const roll of rolls) {
    for (const die of roll.dice ?? []) {
      const results = (die.results ?? []).map(r => ({result: r.result, active: true, hidden: false}));
      if (!results.length) continue;
      // Ash/charcoal dice with glowing ember edges for d20 attacks; blazing molten fire dice for d6/d4 damage.
      const appearance = die.faces === 20 ? PYRO_DICE_ATK_APPEARANCE : PYRO_DICE_FIRE_APPEARANCE;
      const key = `${die.faces}`;
      let entry = byFaces.get(key);
      if (!entry) {
        entry = {faces: die.faces, options: {appearance}, results: []};
        byFaces.set(key, entry);
      }
      entry.results.push(...results);
    }
  }
  if (!byFaces.size) return rolls;
  const batches = [];
  let curTerms = [], curCount = 0;
  const flush = () => {
    if (!curTerms.length) return;
    const expr = [];
    for (let idx = 0; idx < curTerms.length; idx++) {
      if (idx > 0) expr.push(fromData({class: 'OperatorTerm', operator: '+', evaluated: true}));
      expr.push(curTerms[idx]);
    }
    try { batches.push(Roll.fromTerms(expr)); }
    catch { for (const t of curTerms) batches.push(Roll.fromTerms([t])); }
    curTerms = []; curCount = 0;
  };
  for (const {faces, options, results} of byFaces.values()) {
    let i = 0;
    while (i < results.length) {
      const space = cap - curCount;
      if (space <= 0) { flush(); continue; }
      const chunk = results.slice(i, i + space);
      i += chunk.length;
      const term = fromData({class: 'Die', faces, number: chunk.length, results: chunk, evaluated: true, options});
      curTerms.push(term);
      curCount += chunk.length;
      if (curCount >= cap) flush();
    }
  }
  flush();
  return batches.length ? batches : rolls;
}
async function pyroWaitQueue(maxMs = 6000) {
  const queue = game.dice3d?.queue;
  if (!queue?.idle || !queue.nextAnimation) return;
  const deadline = Date.now() + maxMs;
  while ((queue.nextAnimation._items?.length || queue.nextAnimation._isProcessing || queue.hiddenAnimationQueue?.length) && Date.now() < deadline && !pyroRun.stop) {
    await new Promise(resolve => setTimeout(resolve, 32));
  }
  try { await pyroWithTimeout(queue.idle(), Math.max(500, deadline - Date.now())); } catch {}
}

/* ---------------- Chat Card & Publishing ---------------- */

function pyroDieIcon(faces) {
  const cls = faces === 20 ? 'fa-dice-d20' : faces === 4 ? 'fa-dice-d4' : 'fa-dice-d6';
  const col = faces === 20 ? '#e5d9cc' : faces === 4 ? '#ffd27d' : '#ffad69';
  return `<i class="fas ${cls}" aria-hidden="true" style="font-size:15px;color:${col};line-height:1"></i>`;
}

function pyroTooltip(roll) {
  const dice = [...roll.dice], formula = String(roll.formula), parts = [];
  let cursor = 0;
  const values = die => die.results.map(r => pyroRetained(r) ? pyroEsc(r.result) : `<s style="opacity:.58">${pyroEsc(r.result)}</s>`).join(' | ');
  for (const match of formula.matchAll(/\b\d*d(\d+)(?:[a-z]+(?:[<>=]+\d+|\d+)?)*/gi)) {
    const index = dice.findIndex(d => d.faces === Number(match[1]));
    if (index < 0) continue;
    const die = dice.splice(index, 1)[0];
    const label = die.faces === 20 && /k[hl]1\b/i.test(match[0]) ? '1d20' : match[0];
    parts.push(pyroEsc(formula.slice(cursor, match.index)), `${pyroEsc(label)}(${values(die)})`);
    cursor = match.index + match[0].length;
  }
  parts.push(pyroEsc(formula.slice(cursor)), ` = <b>${pyroEsc(roll.total)}</b>`);
  for (const die of dice) parts.push(`<br>${pyroEsc(die.expression ?? `d${die.faces}`)}(${values(die)})`);
  return `<span style="overflow-wrap:anywhere">${parts.join('')}</span>`;
}

function pyroAnchor(roll, color = '#f7ede2', faces = 20) {
  const anchor = roll.toAnchor({
    classes: ['inline-dsn-hidden'],
    dataset: {tooltipHtml: pyroTooltip(roll)},
    attrs: {style: `display:inline-flex;align-items:center;gap:5px;color:${color};background:none;border:0;padding:0;font-weight:700`}
  });
  anchor.innerHTML = `${pyroDieIcon(faces)}<span>${pyroEsc(roll.total)}</span>`;
  return anchor.outerHTML;
}

function pyroBuildCard({rays, burstResult, igniteMap, cardOnly}) {
  const modeMeta = pyroState.castMode === 'combo'
    ? `ПОСОХ 3 Р. + QUICKENED ${pyroState.slotKey === 'pact' ? `ПАКТ ${pyroState.slotLevel}` : `${pyroState.slotLevel} Р.`}`
    : pyroState.castMode === 'staff'
      ? `ПОСОХ · 3 РІВЕНЬ${pyroState.quickened ? ' · QUICKENED' : ''}`
      : `${pyroState.slotKey === 'pact' ? `ПАКТ ${pyroState.slotLevel}` : `${pyroState.slotLevel} РІВЕНЬ`}${pyroState.quickened ? ' · QUICKENED' : ''}`;

  // Group rays by target so stacked shots on one boss stay ultra-compact in 250–270 px chat width.
  const groups = [];
  const groupByKey = new Map();
  for (const r of rays) {
    const key = r.target ? pyroIdentity(r.target) : '__untargeted__';
    let grp = groupByKey.get(key);
    if (!grp) {
      grp = {key, target: r.target, rays: []};
      groupByKey.set(key, grp);
      groups.push(grp);
    }
    grp.rays.push(r);
  }

  const groupsHtml = groups.map(grp => {
    const name = grp.target ? grp.target.name : 'Без цілі';
    const ign = grp.target ? igniteMap.get(grp.key) : null;
    const ignBadge = ign
      ? `<span title="Hot Streak · Ignite: ${ign.prevStacks ? `було ${ign.prevStacks}d4, ` : ''}+${ign.fireHits}d4 за вогонь → ${ign.newStacks}d4 на початку ходу" style="font-size:10px;color:#ffb86b;background:#3a2319;border:1px solid #7d4528;border-radius:4px;padding:1px 5px;white-space:nowrap">🔥 ${ign.prevStacks ? `${ign.prevStacks}→` : ''}${ign.newStacks}d4</span>`
      : '';
    const rowsHtml = grp.rays.map(r => {
      const atkColor = r.natural === 1 ? '#f2958f' : r.critical ? '#98e2b9' : '#f7ede2';
      const tag = pyroState.castMode === 'combo'
        ? `<span title="${pyroEsc(r.label)}" style="font-size:9px;color:${r.source === 'staff' ? '#d4b287' : '#ffad69'};min-width:18px">${r.source === 'staff' ? 'П' : 'Q'}${r.index}</span>`
        : `<span style="font-size:9px;color:#b8a391;min-width:16px">#${r.index}</span>`;
      // Hidden by default in stored HTML so players never see hit/miss spoilers; revealed only on GM clients by spell-cards.js.
      const hitBadge = `<span data-fantik-hit-badge="${pyroEsc(r.id)}" style="display:none;align-items:center;justify-content:center;width:18px;height:18px;font-size:11px;font-weight:700;border-radius:4px;border:1px solid #457559;background:#1e3326;color:#98e2b9;margin-left:auto"></span>`;
      const critTag = r.critical ? '<span style="font-size:9px;color:#98e2b9;font-weight:700">КРИТ</span>' : '';
      return `<div data-fantik-attack-toggle="${pyroEsc(r.id)}" style="display:flex;align-items:center;gap:10px;margin-top:5px;font-size:21px;line-height:1.15">${tag}${pyroAnchor(r.attack, atkColor, 20)}<span data-fantik-row-damage>${pyroAnchor(r.damage, '#ff9d57', 6)}</span>${critTag}${hitBadge}</div>`;
    }).join('');
    return `<div style="border-top:1px solid #4c3a32;padding-top:8px;margin-top:8px"><div style="display:flex;align-items:center;justify-content:space-between;gap:6px;flex-wrap:wrap"><b style="font:14px/1.25 Georgia,serif;overflow-wrap:anywhere">${pyroEsc(name)}</b>${ignBadge}</div>${rowsHtml}</div>`;
  }).join('');

  let burstHtml = '';
  if (burstResult?.roll) {
    const bMeta = PYRO_BURST_MODES[burstResult.mode] ?? PYRO_BURST_MODES.fire;
    const bTarget = burstResult.target?.name ?? (burstResult.mode === 'temp' ? (pyroCaster?.name ?? 'Заклинач') : 'Без цілі');
    const bKind = burstResult.mode === 'temp' ? 'Тимч. ОЗ' : bMeta.short;
    burstHtml = `<div ${burstResult.mode !== 'temp' ? 'data-fantik-on-first-hit' : ''} style="border-top:1px solid #593e30;padding-top:8px;margin-top:8px"><div style="display:flex;align-items:center;justify-content:space-between;gap:6px;flex-wrap:wrap"><span style="font-size:10px;color:#ffd27d;letter-spacing:.4px">✦ SPELLFIRE BURST · ${pyroEsc(bKind.toUpperCase())}</span><span style="font-size:11px;color:#d6c5b8;overflow-wrap:anywhere">${pyroEsc(bTarget)}</span></div><div style="display:flex;align-items:center;gap:12px;margin-top:5px;font-size:20px;line-height:1.15">${pyroAnchor(burstResult.roll, bMeta.color, 4)}</div></div>`;
  }

  const totalFire = rays.reduce((s, r) => s + Number(r.damage?.total || 0), 0)
    + (burstResult?.mode === 'fire' ? Number(burstResult.roll?.total || 0) : 0);
  const subBadgesHtml = [];
  if (!cardOnly && rays.length) subBadgesHtml.push(`Σ <span data-fantik-hit-sum>${totalFire}</span> вогню`);
  subBadgesHtml.push('Ігнор опору вогню');
  if (pyroElvenEligible() && rays.some(r => r.mode === 'adv')) subBadgesHtml.push('3d20');

  return `<section class="fantik-spell-card" style="box-sizing:border-box;overflow:hidden;background:#1f1b1a;color:#f7ede2;border:1px solid #8c5334;border-radius:9px;padding:11px;font:12px/1.4 sans-serif"><div style="display:flex;justify-content:space-between;gap:6px;color:#d9a477;font-size:9px;letter-spacing:.9px"><span>SCORCHING RAY</span><span>${pyroEsc(modeMeta)}</span></div><img alt="Scorching Ray" src="${PYRO_ART_URI}" style="display:block;width:100%;height:62px;object-fit:contain;border:0"><div style="font:19px/1.15 Georgia,serif;text-align:center;margin:0 0 4px">Палючий промінь</div><div style="color:#ffae6b;font-size:10px;text-align:center;margin-bottom:6px">${subBadgesHtml.join(' · ')}</div>${cardOnly ? '<div style="text-align:center;color:#bfb0a4;padding:4px 0">Лише картка в чат</div>' : (groupsHtml || '<div style="text-align:center;color:#bfb0a4">Без цілі</div>')}${burstHtml}<div data-fantik-damage style="margin-top:9px"></div></section>`;
}

async function pyroPublish({rays, burstResult, igniteMap, cardOnly}) {
  const native = game.modules.get('fantik-automations')?.active
    && Number(game.modules.get('fantik-automations').api?.spellCards?.version) >= 4;

  // Split into 1 card per unique target so native Apply Damage applies ONLY that target's damage!
  const groups = [];
  const byKey = new Map();
  for (const r of rays) {
    const key = r.target ? pyroIdentity(r.target) : '__untargeted__';
    let grp = byKey.get(key);
    if (!grp) {
      grp = {key, target: r.target, rays: [], burst: null};
      byKey.set(key, grp);
      groups.push(grp);
    }
    grp.rays.push(r);
  }
  if (!groups.length) groups.push({key: '__untargeted__', target: null, rays: [], burst: null});

  // Attach Spellfire Burst to its matching target's card (defaults to the first target in the cast).
  // If an enemy burst target was explicitly picked outside the ray targets, give it its own card so Apply Damage never mixes targets.
  if (burstResult?.roll) {
    const bKey = burstResult.target ? pyroIdentity(burstResult.target) : null;
    if (bKey && byKey.has(bKey)) {
      byKey.get(bKey).burst = burstResult;
    } else if (burstResult.mode !== 'temp' && burstResult.target && groups[0].target) {
      const grp = {key: bKey, target: burstResult.target, rays: [], burst: burstResult};
      byKey.set(bKey, grp);
      groups.push(grp);
    } else {
      groups[0].burst = burstResult;
    }
  }

  for (let gi = 0; gi < groups.length; gi++) {
    const grp = groups[gi];
    const targetMap = new Map();
    if (grp.target?.document?.uuid && grp.target?.actor?.uuid) {
      targetMap.set(grp.target.document.uuid, {
        token: grp.target.document.uuid, actor: grp.target.actor.uuid,
        name: grp.target.name, img: grp.target.document.texture?.src ?? ''
      });
    }
    if (grp.burst && grp.burst.mode !== 'temp' && grp.burst.target?.document?.uuid && grp.burst.target?.actor?.uuid) {
      targetMap.set(grp.burst.target.document.uuid, {
        token: grp.burst.target.document.uuid, actor: grp.burst.target.actor.uuid,
        name: grp.burst.target.name, img: grp.burst.target.document.texture?.src ?? ''
      });
    }
    const targets = [...targetMap.values()];
    const grpHitCount = grp.rays.filter(r => r.hit !== false).length;
    const damageRolls = [];
    for (const r of grp.rays) if (r.damage && r.hit !== false) damageRolls.push(r.damage);
    if (grp.burst?.roll && grp.burst.mode !== 'temp' && (grpHitCount > 0 || !grp.rays.length)) damageRolls.push(grp.burst.roll);

    const hasAnyDamage = grp.rays.some(r => r.damage) || (grp.burst?.roll && grp.burst.mode !== 'temp');
    const useFantikCard = native && targets.length > 0 && hasAnyDamage;
    const content = pyroBuildCard({rays: grp.rays, burstResult: grp.burst, igniteMap, cardOnly});
    const grpIgnite = grp.target && igniteMap.has(grp.key) ? [igniteMap.get(grp.key)] : [];
    const prevStacks = grp.target?.actor ? (igniteMap.get(grp.key)?.prevStacks ?? pyroReadIgniteStacks(grp.target.actor)) : 0;
    const interactiveHits = useFantikCard && grp.rays.length ? {
      entries: grp.rays.map(r => ({
        id: r.id,
        hit: r.hit !== false,
        total: Number(r.damage?.total || 0),
        roll: r.damage?.toJSON?.() ?? null
      })),
      onFirstHit: grp.burst && grp.burst.mode !== 'temp' && grp.burst.roll
        ? {
          id: 'burst',
          total: Number(grp.burst.roll.total || 0),
          includeInSum: grp.burst.mode === 'fire',
          roll: grp.burst.roll.toJSON?.() ?? null
        }
        : null
    } : null;
    const worldFlag = {
      version: 2,
      castId: pyroState.castId,
      cardIndex: gi,
      cardCount: groups.length,
      castMode: pyroState.castMode,
      slotLevel: pyroState.slotLevel,
      burst: grp.burst ? pyroState.burst : 'off',
      burstIsFire: grp.burst?.mode === 'fire',
      resources: pyroState.resources,
      actor: pyroCaster?.uuid ?? null,
      targetUuid: grp.target?.document?.uuid ?? null,
      prevStacks,
      applyBurning: !!pyroState.applyBurning,
      autoBurnTurn: !!pyroState.autoBurnTurn,
      casterUserId: game.user.id,
      sceneId: pyroScene,
      rays: grp.rays.map(r => ({i: r.index, id: r.id, s: r.source, t: r.target?.document?.uuid ?? null, a: r.attack.total, d: r.damage.total, nat: r.natural, c: r.critical ? 1 : 0, h: r.hit !== false ? 1 : 0})),
      ignite: grpIgnite.map(e => ({t: pyroIdentity(e.target), prev: e.prevStacks, add: e.fireHits, total: e.newStacks}))
    };
    const msgType = hasAnyDamage ? 'damage' : undefined;
    const msgId = foundry.utils.randomID();
    const buildData = () => ({
      _id: msgId,
      speaker: pyroSpeaker(),
      content,
      rolls: [...damageRolls],
      ...pyroState.privacy,
      ...(msgType ? {type: msgType, system: {targets}} : {}),
      flags: {
        'dice-so-nice': {skip: true},
        ...(useFantikCard ? {'fantik-automations': {spellCard: {version: 2, targets, damage: true, ...(interactiveHits ? {interactiveHits} : {})}}} : {}),
        world: {fantikPyroCast: worldFlag}
      }
    });
    await pyroSend(buildData);
  }
  pyroRecoveryRolls.length = 0;
  for (const pending of pyroPendingMessages.splice(0)) { try { await pyroWithTimeout(pending.delete(), 1500); } catch {} }
}

async function pyroSend(buildData) {
  for (;;) {
    const data = typeof buildData === 'function' ? buildData() : {...buildData, ...(Array.isArray(buildData.rolls) ? {rolls: [...buildData.rolls]} : {})};
    try {
      const message = await ChatMessage.create(data, {keepId: true});
      if (!message) throw new Error('Сервер не підтвердив створення картки.');
      return message;
    } catch (error) {
      console.error('Pyromancer Scorching Ray | Card data retained', data, error);
      const retry = await foundry.applications.api.DialogV2.wait({
        window: {title: 'Scorching Ray · картка'},
        content: '<p>Картку не підтверджено. Перевір чат перед повторенням. Кидки збережено в пам’яті.</p>',
        buttons: [
          {action: 'retry', label: 'Повторити надсилання', default: true, callback: () => true},
          {action: 'cancel', label: 'Завершити', callback: () => false}
        ],
        rejectClose: false
      });
      if (!retry) {
        globalThis[Symbol.for('fantik.pyromancer.unsent')] = data;
        error.pyroDeliveryCancelled = true;
        throw error;
      }
    }
  }
}

/* ---------------- Scene Geometry & Target Validation ---------------- */

function pyroUnits() {
  const units = String(globalThis.canvas?.scene?.grid?.units ?? 'ft').toLowerCase();
  return {units, metric: /^(m|м|met(?:er|re)s?|метр[иів]*)$/.test(units)};
}
function pyroRayRange() { return pyroUnits().metric ? 36 : 120; }
function pyroBurstRange() { return pyroUnits().metric ? 9 : 30; }

function pyroNearestCell(token, other) {
  const g = Number(canvas.grid.size || 100), c = token.center ?? token;
  if (!Number.isFinite(token.w) || !Number.isFinite(token.h) || (token.w <= g && token.h <= g)) return c;
  const o = other?.center ?? other ?? c, hw = g / 2;
  const x = token.w > g ? Math.max(token.x + hw, Math.min(o.x, token.x + token.w - hw)) : c.x;
  const y = token.h > g ? Math.max(token.y + hw, Math.min(o.y, token.y + token.h - hw)) : c.y;
  return {x, y};
}
function pyroDistance(a, b) {
  if (!a || !b || !pyroSceneReady()) return null;
  if (a === b) return 0;
  try { return canvas.grid.measurePath([pyroNearestCell(a, b), pyroNearestCell(b, a)]).distance; } catch { return null; }
}
function pyroRayTargetStatus(t) {
  const distance = pyroDistance(pyroCasterToken, t);
  const out = distance != null && distance > pyroRayRange() + 1e-6;
  return {allowed: !out || pyroState.overrideRange, out, distance};
}
function pyroBurstTargetStatus(t) {
  const distance = pyroDistance(pyroCasterToken, t);
  const out = distance != null && distance > pyroBurstRange() + 1e-6;
  return {allowed: !out || pyroState.overrideRange, out, distance};
}
function pyroResolveBurstTarget(assignments) {
  if (pyroState.burst === 'off') return null;
  if (pyroState.burstTarget && pyroSceneReady()) {
    const live = canvas.tokens.get(pyroState.burstTarget.id);
    if (live?.actor && live.isVisible) return live;
  }
  if (pyroState.burst === 'temp') return pyroCasterToken ?? null;
  // Default to the very first targeted enemy in the volley (adds Spellfire Burst to that first card).
  return assignments.find(a => a.target)?.target ?? null;
}
function pyroHit(event) {
  if (!pyroSceneReady()) return null;
  const p = canvas.canvasCoordinatesFromClient({x: event.clientX, y: event.clientY});
  const list = canvas.tokens.placeables;
  for (let i = list.length - 1; i >= 0; i--) {
    const t = list[i];
    if (t.actor && t.isVisible && t.visible !== false && p.x >= t.x && p.x <= t.x + t.w && p.y >= t.y && p.y <= t.y + t.h) return t;
  }
  return null;
}
function pyroRefresh() { pyroUI?.render(); pyroVisual?.refresh(); }

/* ---------------- Compact Picker UI ---------------- */

function pyroCreateUI() {
  const root = document.createElement('section');
  root.id = 'fantik-pyro-ray';
  root.setAttribute('aria-label', 'Scorching Ray · Піромант');
  const slotOptions = Array.from({length: 8}, (_, i) => `<option value="spell${i + 2}">${i + 2} рівень (${i + 3} пр.)</option>`).join('')
    + (pyroCaster?.system?.spells?.pact ? `<option value="pact">Пакт · ${Math.max(2, Number(pyroCaster.system.spells.pact.level) || 2)} р.</option>` : '');
  root.innerHTML = `<style>
  #fantik-pyro-ray{position:fixed;z-index:10000;left:50%;bottom:92px;transform:translateX(-50%);width:392px;max-width:calc(100vw - 24px);padding:13px;box-sizing:border-box;border:1px solid #8c5334;border-radius:10px;background:#1f1b1afa;color:#f7ede2;box-shadow:0 12px 42px #0009;font:12px/1.4 sans-serif;pointer-events:auto}
  #fantik-pyro-ray *{box-sizing:border-box}#fantik-pyro-ray [hidden]{display:none!important}
  #fantik-pyro-ray button,#fantik-pyro-ray select,#fantik-pyro-ray input{appearance:none!important;box-shadow:none!important;font:12px/1.35 sans-serif!important;color:#f7ede2!important;background:#2c2523!important;border:1px solid #6b4b3b!important;border-radius:5px!important;height:30px;min-height:30px;max-width:100%;min-width:0;padding:4px 8px!important;margin:0!important;line-height:1.35!important;width:auto}
  #fantik-pyro-ray button::before,#fantik-pyro-ray button::after{content:none!important}#fantik-pyro-ray button{cursor:pointer;display:inline-flex;align-items:center;justify-content:center;gap:4px;white-space:normal}#fantik-pyro-ray button:disabled{opacity:.48;cursor:default}#fantik-pyro-ray button:hover{border-color:#ff9d57!important}#fantik-pyro-ray button:focus-visible,#fantik-pyro-ray select:focus-visible,#fantik-pyro-ray input:focus-visible{outline:2px solid #ff9d57;outline-offset:2px}
  #fantik-pyro-ray header{display:flex;align-items:center;gap:7px;margin-bottom:10px}#fantik-pyro-ray [data-drag]{flex:1;cursor:grab;touch-action:none;user-select:none}#fantik-pyro-ray .pyro-title{font:18px Georgia,serif;color:#fff2e4}#fantik-pyro-ray .pyro-muted{font:10px/1.4 sans-serif;color:#c7b2a0}
  #fantik-pyro-ray .pyro-grid{display:grid;grid-template-columns:1.25fr 1fr;gap:7px;margin-bottom:7px}#fantik-pyro-ray .pyro-field{display:grid;gap:3px;min-width:0;font-size:10px;color:#cfb6a1}#fantik-pyro-ray .pyro-field select{width:100%}
  #fantik-pyro-ray .pyro-row2{display:grid;grid-template-columns:1fr auto;gap:7px;align-items:end;margin-bottom:4px}
  #fantik-pyro-ray [data-toggle]{justify-content:flex-start;border:0!important;background:transparent!important;padding:3px 0!important;font-size:11px!important}#fantik-pyro-ray [data-toggle] i{width:27px;height:15px;background:#524642;border-radius:9px;position:relative;display:inline-block;flex:none;margin-right:3px}#fantik-pyro-ray [data-toggle] i:after{content:'';position:absolute;left:2px;top:2px;width:11px;height:11px;border-radius:50%;background:#d9cec4}#fantik-pyro-ray [data-toggle][aria-checked=true] i{background:#c45c27}#fantik-pyro-ray [data-toggle][aria-checked=true] i:after{left:14px;background:#fff0cc}
  #fantik-pyro-ray .pyro-switches{display:flex;align-items:center;justify-content:space-between;gap:8px}
  #fantik-pyro-ray .pyro-modes{display:grid;grid-template-columns:1fr 1fr 1.15fr;gap:0;margin-top:6px}#fantik-pyro-ray .pyro-modes button{border-radius:0!important;font-size:11px!important}#fantik-pyro-ray .pyro-modes button:first-child{border-radius:5px 0 0 5px!important}#fantik-pyro-ray .pyro-modes button:last-child{border-radius:0 5px 5px 0!important}#fantik-pyro-ray .pyro-modes button[aria-pressed=true]{background:#e87d35!important;color:#1b1411!important;border-color:#ff9d57!important;font-weight:600!important}
  #fantik-pyro-ray [data-settings]{position:absolute;bottom:calc(100% + 8px);left:0;width:100%;max-height:55vh;overflow:auto;background:#251f1e;border:1px solid #8c5334;border-radius:9px;padding:12px;box-shadow:0 8px 25px #0008}#fantik-pyro-ray .pyro-setting{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1.15fr);gap:8px;align-items:center;margin-bottom:8px}#fantik-pyro-ray .pyro-setting:last-child{margin-bottom:0}#fantik-pyro-ray .pyro-setting select,#fantik-pyro-ray .pyro-setting input{width:100%}
  #fantik-pyro-ray [data-status]{padding-top:7px;min-height:24px;color:#ffc88c;font-size:11px;overflow-wrap:anywhere}
  #fantik-pyro-ray .pyro-actions{display:contents}#fantik-pyro-ray .pyro-primary{background:#e87d35!important;color:#1b1411!important;border-color:#ff9d57!important;font-weight:600!important}#fantik-pyro-ray .pyro-footer{display:flex;flex-wrap:nowrap;gap:5px;margin-top:8px;padding-top:8px;border-top:1px solid #4c3a32}#fantik-pyro-ray .pyro-footer button{flex:1 1 auto;white-space:nowrap;font-size:10px!important;padding:4px!important;background:transparent!important}#fantik-pyro-ray .pyro-footer button.pyro-primary{background:#e87d35!important}#fantik-pyro-ray .pyro-footer [data-undo]{flex:0 0 26px}
  </style>
  <header><div data-drag><div class="pyro-title">Scorching Ray</div><div class="pyro-muted" data-counter></div></div><button type="button" data-gear aria-label="Налаштування">⚙</button><button type="button" data-end aria-label="Завершити">×</button></header>
  <div class="pyro-grid">
    <label class="pyro-field">Режим касту<select name="castMode">${Object.entries(PYRO_CAST_MODES).map(([v, m]) => `<option value="${v}">${m.label}</option>`).join('')}</select></label>
    <label class="pyro-field" data-slot-wrap>Комірка<select name="slotKey">${slotOptions}</select></label>
  </div>
  <div class="pyro-row2">
    <label class="pyro-field">Spellfire Burst<select name="burst">${Object.entries(PYRO_BURST_MODES).map(([v, m]) => `<option value="${v}">${m.label}</option>`).join('')}</select></label>
    <button type="button" data-toggle="quickened" role="switch" aria-checked="false" title="Quickened Spell (2 SP)"><i></i><span>Quickened (2 SP)</span></button>
  </div>
  <div class="pyro-switches">
    <button type="button" data-toggle="consume" role="switch" aria-checked="false"><i></i><span>Списати ресурси</span></button>
    <button type="button" data-toggle="range" role="switch" aria-checked="false"><i></i><span>Ігнорувати відстань</span></button>
  </div>
  <div class="pyro-modes" role="group" aria-label="Режим атаки"><button type="button" data-mode="dis">Завада</button><button type="button" data-mode="normal">Нормальна</button><button type="button" data-mode="adv">Перевага</button></div>
  <div data-settings hidden>
    ${pyroState.sources.length ? `<label class="pyro-setting"><span>Джерело заклять</span><select name="ability">${pyroState.sources.map(s => `<option value="${s.value}">${pyroEsc(s.label)}</option>`).join('')}</select></label>` : ''}
    <label class="pyro-setting" data-manual><span>Бонус атаки</span><input name="bonus" type="number" step="1" placeholder="Бонус"></label>
    ${pyroState.staffItems.length ? `<label class="pyro-setting"><span>Enspelled Staff</span><select name="staffId">${pyroState.staffItems.map(s => `<option value="${s.id}">${pyroEsc(s.label)}</option>`).join('')}</select></label>` : ''}
    ${pyroState.spSources.length ? `<label class="pyro-setting"><span>Sorcery Points</span><select name="spSourceId">${pyroState.spSources.map(s => `<option value="${s.id}">${pyroEsc(s.label)}</option>`).join('')}<option value="manual">Вручну</option></select></label>` : ''}
    <div class="pyro-setting"><span>Ельф. точність (3d20)</span><button type="button" data-toggle="elvenAccuracy" role="switch"><i></i><span></span></button></div>
    <div class="pyro-setting"><span>Ефект Burning (Ignite)</span><button type="button" data-toggle="applyBurning" role="switch"><i></i><span></span></button></div>
    <div class="pyro-setting"><span>Кидок горіння на старті ходу</span><button type="button" data-toggle="autoBurnTurn" role="switch"><i></i><span></span></button></div>
    <div class="pyro-setting"><span>Анімації JB2A</span><button type="button" data-toggle="effects" role="switch"><i></i><span></span></button></div>
  </div>
  <div data-status role="status" aria-live="polite"></div>
  <div class="pyro-footer"><div class="pyro-actions" data-actions></div><button type="button" data-untargeted>Без цілі</button><button type="button" data-card>Лише картка в чат</button></div>`;
  document.body.append(root);

  const field = n => root.querySelector(`[name="${n}"]`);
  field('castMode').value = pyroState.castMode;
  field('slotKey').value = pyroState.slotKey;
  field('burst').value = pyroState.burst;
  if (field('ability')) field('ability').value = pyroState.ability;
  if (field('staffId')) field('staffId').value = pyroState.staffId;
  if (field('spSourceId')) field('spSourceId').value = pyroState.spSourceId;

  let waiter, closed = false, drag = null, actionKey = null, moveRaf = null, pendingMove = null;
  const signal = value => { if (waiter) { const resolve = waiter; waiter = null; resolve(value); } };
  const board = () => globalThis.canvas?.app?.view ?? globalThis.canvas?.app?.canvas ?? document.getElementById('board');
  const initialBoard = board(), aimClass = `fantik-pyro-aim-${pyroState.castId}`;
  const aimStyle = document.createElement('style');
  root.append(aimStyle);
  let cursorColor = null;

  function syncCursor(planning) {
    initialBoard?.classList.toggle(aimClass, planning && pyroSceneReady());
    if (!planning) return;
    const color = pyroState.hover && pyroState.hoverStatus && !pyroState.hoverStatus.allowed ? '#ff6c66' : '#ff9447';
    if (color === cursorColor) return;
    cursorColor = color;
    const ticks = 'M2 16H10M22 16H30M16 2V10M16 22V30';
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="32" height="32" viewBox="0 0 32 32"><g fill="none" stroke-linecap="round"><circle cx="16" cy="16" r="9" stroke="#18100d" stroke-width="4"/><circle cx="16" cy="16" r="9" stroke="${color}" stroke-width="1.8"/><path d="${ticks}" stroke="#18100d" stroke-width="4"/><path d="${ticks}" stroke="${color}" stroke-width="1.8"/></g><circle cx="16" cy="16" r="1.6" fill="${color}" stroke="#18100d" stroke-width=".7"/></svg>`;
    aimStyle.textContent = `.${aimClass}{cursor:url("${pyroSvgUri(svg)}") 16 16,crosshair!important;}`;
  }

  function hint(text) { root.querySelector('[data-status]').textContent = text; }

  const onPointer = event => {
    if (event.target !== board() || pyroState.phase !== 'plan') return;
    if (event.button === 0) {
      event.preventDefault(); event.stopImmediatePropagation();
      const target = pyroHit(event);
      if (!target) return;
      const status = pyroRayTargetStatus(target);
      if (!status.allowed) { hint('Поза дистанцією променя (120 фт).'); return; }
      signal({action: 'add', target});
    } else if (event.button === 2 && pyroState.burst !== 'off') {
      const target = pyroHit(event);
      if (!target) return;
      event.preventDefault(); event.stopImmediatePropagation();
      signal({action: 'setBurstTarget', target});
    }
  };
  const onContextMenu = event => {
    if (event.target === board() && pyroState.phase === 'plan' && pyroState.burst !== 'off' && pyroHit(event)) {
      event.preventDefault();
    }
  };
  const flushMove = () => {
    moveRaf = null;
    const event = pendingMove; pendingMove = null;
    if (!event || closed) return;
    const target = event.target === board() && pyroState.phase === 'plan' ? pyroHit(event) : null;
    if (target !== pyroState.hover) {
      pyroState.hover = target;
      pyroState.hoverStatus = target ? pyroRayTargetStatus(target) : null;
      pyroRefresh();
    }
  };
  const onMove = event => {
    if (drag) {
      root.style.left = `${Math.max(8, Math.min(innerWidth - root.offsetWidth - 8, event.clientX - drag.x))}px`;
      root.style.top = `${Math.max(8, Math.min(innerHeight - root.offsetHeight - 8, event.clientY - drag.y))}px`;
      return;
    }
    if (pyroState.phase !== 'plan') return;
    pendingMove = event;
    if (moveRaf === null) moveRaf = requestAnimationFrame(flushMove);
  };
  const onUp = () => { drag = null; };
  const onKey = event => {
    if (event.key === 'Escape' && pyroState.phase !== 'rolling') { event.preventDefault(); event.stopImmediatePropagation(); signal({action: 'end'}); }
    if (event.key === 'Backspace' && !/INPUT|SELECT|TEXTAREA/.test(event.target?.tagName) && pyroState.phase === 'plan') { event.preventDefault(); signal({action: 'undo'}); }
  };

  root.querySelector('[data-gear]').onclick = () => { root.querySelector('[data-settings]').hidden = !root.querySelector('[data-settings]').hidden; };
  root.querySelector('[data-end]').onclick = () => {
    if (pyroState.phase === 'rolling') { pyroRun.stop = true; hint('Завершення після кидка…'); }
    else signal({action: 'end'});
  };
  root.querySelector('[data-card]').onclick = () => signal({action: 'cardOnly'});
  root.querySelector('[data-untargeted]').onclick = () => signal({action: 'untargeted'});
  root.querySelector('[data-drag]').onpointerdown = event => {
    if (event.button !== 0) return;
    event.preventDefault();
    const r = root.getBoundingClientRect();
    drag = {x: event.clientX - r.left, y: event.clientY - r.top};
    root.style.left = `${r.left}px`; root.style.top = `${r.top}px`;
    root.style.bottom = 'auto'; root.style.transform = 'none';
  };
  root.querySelectorAll('[data-mode]').forEach(b => b.onclick = () => {
    pyroState.attackMode = b.dataset.mode;
    pyroSavePrefs();
    render();
  });
  root.querySelectorAll('[data-toggle]').forEach(b => b.onclick = () => {
    const map = {consume: 'consume', range: 'overrideRange', quickened: 'quickened', elvenAccuracy: 'elvenAccuracy', applyBurning: 'applyBurning', autoBurnTurn: 'autoBurnTurn', effects: 'effects'};
    const key = map[b.dataset.toggle];
    if (!key) return;
    if (key === 'quickened' && pyroState.castMode === 'combo') return;
    pyroState[key] = !pyroState[key];
    if (key === 'quickened') {
      if (pyroState.quickened && pyroState.burst === 'off') { pyroState.burst = 'fire'; field('burst').value = 'fire'; }
      pyroState.consume = pyroCanPay().ok;
    }
    if (key === 'overrideRange' && pyroState.hover) pyroState.hoverStatus = pyroRayTargetStatus(pyroState.hover);
    if (['elvenAccuracy', 'applyBurning', 'autoBurnTurn', 'effects'].includes(key)) pyroSavePrefs();
    pyroRefresh();
  });

  root.addEventListener('change', event => {
    const name = event.target.name;
    if (name === 'castMode') {
      pyroState.castMode = field('castMode').value;
      if (pyroState.castMode === 'combo') {
        pyroState.quickened = true;
        if (pyroState.burst === 'off') { pyroState.burst = 'fire'; field('burst').value = 'fire'; }
      } else {
        pyroState.quickened = false;
      }
      pyroState.queue = pyroState.queue.slice(0, pyroTotalRays());
      pyroState.consume = pyroCanPay().ok;
      pyroSavePrefs();
    }
    if (name === 'slotKey') {
      pyroState.slotKey = field('slotKey').value;
      pyroState.slotLevel = pyroState.slotKey === 'pact'
        ? Math.max(2, Math.min(9, Number(pyroCaster?.system?.spells?.pact?.level) || 2))
        : Number(pyroState.slotKey.replace('spell', '')) || 2;
      pyroState.queue = pyroState.queue.slice(0, pyroTotalRays());
      pyroState.consume = pyroCanPay().ok;
    }
    if (name === 'burst') {
      pyroState.burst = field('burst').value;
      if (pyroState.burst === 'off') pyroState.burstTarget = null;
      pyroSavePrefs();
    }
    if (name === 'ability') { pyroState.ability = field('ability').value; pyroState.attackAvailable = !!pyroAttackData(); }
    if (name === 'bonus') { pyroState.manualBonus = field('bonus').value; pyroState.attackAvailable = !!pyroAttackData(); }
    if (name === 'staffId') { pyroState.staffId = field('staffId').value; pyroState.consume = pyroCanPay().ok; }
    if (name === 'spSourceId') { pyroState.spSourceId = field('spSourceId').value; pyroState.consume = pyroCanPay().ok; }
    pyroRefresh();
  });

  window.addEventListener('pointerdown', onPointer, true);
  window.addEventListener('contextmenu', onContextMenu, true);
  window.addEventListener('pointermove', onMove, true);
  window.addEventListener('pointerup', onUp, true);
  window.addEventListener('pointercancel', onUp, true);
  window.addEventListener('keydown', onKey, true);

  function render() {
    if (closed) return;
    const rolling = pyroState.phase === 'rolling', planning = pyroState.phase === 'plan';
    syncCursor(planning);
    const total = pyroTotalRays();
    const pay = pyroCanPay();
    const casterLabel = pyroCasterToken?.name ?? pyroCaster?.name ?? '';
    root.querySelector('[data-counter]').textContent = `${casterLabel ? `${casterLabel} · ` : ''}Промені ${pyroState.queue.length} / ${total}${pay.summary ? ` · ${pay.summary}` : ''}`;
    root.querySelector('[data-slot-wrap]').hidden = pyroState.castMode === 'staff';
    for (const n of ['castMode', 'slotKey', 'burst', 'ability', 'bonus', 'staffId', 'spSourceId']) {
      if (field(n)) field(n).disabled = rolling;
    }
    const qBtn = root.querySelector('[data-toggle=quickened]');
    qBtn.disabled = rolling || pyroState.castMode === 'combo';
    qBtn.setAttribute('aria-checked', String(pyroState.castMode === 'combo' || pyroState.quickened));

    const toggleMap = {consume: 'consume', range: 'overrideRange', elvenAccuracy: 'elvenAccuracy', applyBurning: 'applyBurning', autoBurnTurn: 'autoBurnTurn', effects: 'effects'};
    for (const [k, prop] of Object.entries(toggleMap)) {
      const b = root.querySelector(`[data-toggle=${k}]`);
      if (!b) continue;
      b.disabled = rolling && k === 'consume';
      b.setAttribute('aria-checked', String(!!pyroState[prop]));
      if (['elvenAccuracy', 'applyBurning', 'autoBurnTurn', 'effects'].includes(k)) {
        b.querySelector('span').textContent = pyroState[prop] ? 'Увімкнено' : 'Вимкнено';
      }
    }
    const consumeBtn = root.querySelector('[data-toggle=consume]');
    consumeBtn.title = pay.ok ? pay.summary : (pay.reason || 'Ресурси недоступні — можна кинути без списання');

    const advLabel = pyroElvenEligible() ? 'Перевага · 3d20' : 'Перевага';
    for (const b of root.querySelectorAll('[data-mode]')) {
      b.disabled = rolling;
      b.setAttribute('aria-pressed', String(b.dataset.mode === pyroState.attackMode));
      if (b.dataset.mode === 'adv' && b.textContent !== advLabel) b.textContent = advLabel;
    }
    root.querySelector('[data-card]').disabled = rolling;
    root.querySelector('[data-untargeted]').disabled = rolling;
    root.querySelector('[data-manual]').hidden = !!(pyroState.attackAvailable && pyroCaster && pyroState.sources.length && !pyroState.manualBonus);
    if (!pyroState.attackAvailable && !pyroState.sources.length) root.querySelector('[data-settings]').hidden = false;

    if (rolling) hint('Кидаємо промені…');
    else {
      const t = pyroState.hover, st = pyroState.hoverStatus;
      if (t) {
        const distTxt = st?.distance != null ? ` · ${Math.round(st.distance * 10) / 10} ${pyroUnits().units}` : '';
        hint(`${t.name}${distTxt}${st?.out ? ' · поза дистанцією' : ''}`);
      } else if (!pyroSceneReady()) {
        hint('Без сцени · доступний кидок без цілі');
      } else if (pyroState.burst !== 'off') {
        hint('ЛКМ — промінь (можна повторювати) · ПКМ — ціль ✦ Burst');
      } else {
        hint('Клікай цілі на сцені (повторний клік — ще промінь)');
      }
    }

    const nextKey = JSON.stringify([pyroState.phase, pyroState.queue.length > 0]);
    if (nextKey === actionKey) return;
    actionKey = nextKey;
    const actions = root.querySelector('[data-actions]');
    actions.replaceChildren();
    if (rolling) return;
    const addBtn = (label, action, primary = false, extra) => {
      const b = document.createElement('button');
      b.type = 'button'; b.textContent = label;
      if (primary) b.className = 'pyro-primary';
      if (extra) extra(b);
      b.onclick = () => signal(action);
      actions.append(b);
    };
    if (pyroState.queue.length) {
      addBtn('Залп!', {action: 'launch'}, true);
      addBtn('↶', {action: 'undo'}, false, b => { b.dataset.undo = ''; b.title = 'Назад · Backspace'; b.setAttribute('aria-label', 'Скасувати останній промінь'); });
    }
    addBtn('Скасувати', {action: 'end'});
  }

  return {
    render, hint, signal,
    wait: () => new Promise(resolve => { waiter = resolve; }),
    destroy() {
      closed = true;
      if (moveRaf !== null) cancelAnimationFrame(moveRaf);
      signal({action: 'end'});
      root.remove();
      window.removeEventListener('pointerdown', onPointer, true);
      window.removeEventListener('contextmenu', onContextMenu, true);
      window.removeEventListener('pointermove', onMove, true);
      window.removeEventListener('pointerup', onUp, true);
      window.removeEventListener('pointercancel', onUp, true);
      window.removeEventListener('keydown', onKey, true);
      initialBoard?.classList.remove(aimClass);
    }
  };
}

/* ---------------- Event-Driven Range Overlay & Sequencer VFX ---------------- */

function pyroCreateVisual() {
  if (!pyroSceneReady() || !canvas.clientCoordinatesFromCanvas) return null;
  const ns = 'http://www.w3.org/2000/svg', svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('aria-hidden', 'true');
  svg.style.cssText = 'position:fixed;inset:0;width:100vw;height:100vh;z-index:79;pointer-events:none;overflow:hidden;';
  svg.innerHTML = '<g data-range><path data-range-shadow fill="none" stroke="#180e0a" stroke-opacity=".8" stroke-width="5.5" stroke-linejoin="round"/><path data-range-tint fill="#ff8b42" fill-opacity=".06" stroke="#ff8b42" stroke-opacity=".9" stroke-width="2.2" stroke-linejoin="round"/><text text-anchor="middle" fill="#fff2e4" stroke="#180e0a" stroke-width="4.5" stroke-linejoin="round" paint-order="stroke" font-family="sans-serif" font-size="11" font-weight="600"></text></g><path data-burst-ring fill="none" stroke="#ffd27d" stroke-opacity=".55" stroke-width="1.6" stroke-dasharray="5 5"/><g data-lines></g><g data-markers></g><path data-hover fill="none" stroke="#ffbd7a" stroke-opacity=".6" stroke-dasharray="3 6"/>';
  document.body.append(svg);

  const rangeEl = svg.querySelector('[data-range]');
  const rangeShadow = svg.querySelector('[data-range-shadow]');
  const rangeTint = svg.querySelector('[data-range-tint]');
  const rangeText = rangeEl.querySelector('text');
  const burstRing = svg.querySelector('[data-burst-ring]');
  const linesEl = svg.querySelector('[data-lines]');
  const markersEl = svg.querySelector('[data-markers]');
  const hoverEl = svg.querySelector('[data-hover]');
  const setAttr = (el, k, v) => { v = String(v); if (el.getAttribute(k) !== v) el.setAttribute(k, v); };

  let frame = null, dead = false, lastMarkers = '', lastLines = '';
  const reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  const publicCast = !pyroState.privacy.blind && !pyroState.privacy.whisper.length;
  const canAnimate = () => pyroState.effects && !reduced && game.modules.get('sequencer')?.active
    && typeof Sequence !== 'undefined' && typeof Sequencer !== 'undefined';
  const availableKey = keys => keys.find(k => { try { return !!Sequencer.Database.getEntry(k); } catch { return false; } });
  const point = t => canvas.clientCoordinatesFromCanvas(t.center ?? t);
  const liveToken = t => t?.id && canvas.tokens.get(t.id) && t.center ? t : null;

  function circlePath(origin, limit) {
    const p = point(origin);
    const gDist = Number(canvas.scene.grid.distance || 5), gSize = Number(canvas.grid.size || 100);
    const halfUnits = Math.max(Number(origin.w) || gSize, Number(origin.h) || gSize) / 2 / gSize * gDist;
    const radius = (limit + halfUnits) / gDist * gSize;
    const edge = point({x: origin.center.x + radius, y: origin.center.y});
    const r = Math.max(4, Math.round(Math.abs(edge.x - p.x)));
    const cx = Math.round(p.x), cy = Math.round(p.y);
    return {d: `M${cx - r} ${cy}a${r} ${r} 0 1 0 ${r * 2} 0a${r} ${r} 0 1 0 ${-r * 2} 0`, cx, topY: cy - r - 10};
  }

  function draw() {
    frame = null;
    if (dead) return;
    if (!pyroSceneReady()) { void destroy(); return; }
    const planning = pyroState.phase === 'plan';
    const origin = liveToken(pyroCasterToken);
    rangeEl.style.display = planning && origin ? '' : 'none';
    if (planning && origin) {
      const main = circlePath(origin, pyroRayRange());
      setAttr(rangeShadow, 'd', main.d);
      setAttr(rangeTint, 'd', main.d);
      setAttr(rangeText, 'x', main.cx);
      setAttr(rangeText, 'y', main.topY);
      const txt = `${pyroRayRange()} ${pyroUnits().units}`;
      if (rangeText.textContent !== txt) rangeText.textContent = txt;
      if (pyroState.burst !== 'off') {
        const inner = circlePath(origin, pyroBurstRange());
        setAttr(burstRing, 'd', inner.d);
      } else {
        setAttr(burstRing, 'd', '');
      }
    } else {
      setAttr(burstRing, 'd', '');
    }

    // Aggregate queued rays per token for clean ×N badges and fan lines.
    const counts = new Map();
    for (const q of pyroState.queue) {
      const t = liveToken(q.target);
      if (!t) continue;
      const cur = counts.get(t.id) ?? {target: t, n: 0};
      cur.n += 1;
      counts.set(t.id, cur);
    }
    const burstTok = pyroState.burst !== 'off' ? liveToken(pyroState.burstTarget) : null;
    const hoverTok = planning ? liveToken(pyroState.hover) : null;

    let mHtml = '', lHtml = '';
    const op = origin ? point(origin) : null;
    const seen = new Set();
    for (const {target: t, n} of counts.values()) {
      seen.add(t.id);
      const p = point(t), edge = point({x: t.x + t.w, y: t.y + t.h});
      const size = Math.max(18, Math.round(Math.abs(edge.x - p.x) + 5));
      const px = Math.round(p.x), py = Math.round(p.y);
      const isBurst = burstTok && burstTok.id === t.id;
      const isHover = t === hoverTok;
      const stroke = isHover && pyroState.hoverStatus && !pyroState.hoverStatus.allowed ? '#ff6c66' : '#ff9d57';
      mHtml += `<g><circle cx="${px}" cy="${py}" r="${size}" fill="none" stroke="${stroke}" stroke-width="${isHover ? 2.2 : 1.4}"/><text x="${px + size}" y="${py - size + 2}" fill="#fff1d6" font-size="13" font-weight="700" stroke="#1c120d" stroke-width="4" paint-order="stroke">×${n}${isBurst ? ' ✦' : ''}</text></g>`;
      if (op) lHtml += `<line x1="${Math.round(op.x)}" y1="${Math.round(op.y)}" x2="${px}" y2="${py}" stroke="#ff9d57" stroke-opacity="${Math.min(.85, .3 + n * .1)}" stroke-width="${Math.min(3, 1.2 + n * .25)}"/>`;
    }
    if (burstTok && !seen.has(burstTok.id)) {
      seen.add(burstTok.id);
      const p = point(burstTok), edge = point({x: burstTok.x + burstTok.w, y: burstTok.y + burstTok.h});
      const size = Math.max(18, Math.round(Math.abs(edge.x - p.x) + 5));
      mHtml += `<g><circle cx="${Math.round(p.x)}" cy="${Math.round(p.y)}" r="${size}" fill="none" stroke="#ffd27d" stroke-width="1.6" stroke-dasharray="4 3"/><text x="${Math.round(p.x) + size}" y="${Math.round(p.y) - size + 2}" fill="#ffd27d" font-size="13" font-weight="700" stroke="#1c120d" stroke-width="4" paint-order="stroke">✦</text></g>`;
    }
    if (hoverTok && !seen.has(hoverTok.id)) {
      const p = point(hoverTok), edge = point({x: hoverTok.x + hoverTok.w, y: hoverTok.y + hoverTok.h});
      const size = Math.max(18, Math.round(Math.abs(edge.x - p.x) + 5));
      const stroke = pyroState.hoverStatus && !pyroState.hoverStatus.allowed ? '#ff6c66' : '#ffbd7a';
      mHtml += `<g><circle cx="${Math.round(p.x)}" cy="${Math.round(p.y)}" r="${size}" fill="none" stroke="${stroke}" stroke-width="2"/></g>`;
    }
    if (mHtml !== lastMarkers) { markersEl.innerHTML = mHtml; lastMarkers = mHtml; }
    if (lHtml !== lastLines) { linesEl.innerHTML = lHtml; lastLines = lHtml; }
    if (planning && op && hoverTok) {
      const b = point(hoverTok);
      setAttr(hoverEl, 'd', `M${Math.round(op.x)} ${Math.round(op.y)}L${Math.round(b.x)} ${Math.round(b.y)}`);
    } else setAttr(hoverEl, 'd', '');
  }

  function refresh() { if (!dead && frame === null) frame = requestAnimationFrame(draw); }
  const hooks = [['canvasPan', Hooks.on('canvasPan', refresh)], ['updateToken', Hooks.on('updateToken', refresh)]];
  window.addEventListener('resize', refresh);

  async function fireVolley(originTok, assignments, burstMode, burstTok) {
    if (dead || !canAnimate() || !pyroSceneReady() || !originTok?.center || !assignments.length) return;
    try {
      const rayKey = availableKey([
        'jb2a.scorching_ray.orange', 'jb2a.scorching_ray.01.orange',
        'jb2a.fire_bolt.orange', 'jb2a.eldritch_blast.orange'
      ]);
      const burstKey = burstMode === 'temp'
        ? availableKey(['jb2a.cure_wounds.400px.yellow', 'jb2a.healing_generic.200px.yellow02'])
        : availableKey(['jb2a.explosion.orange.0', 'jb2a.fireball.explosion.orange', 'jb2a.impact.fire.01.orange']);

      const seq = new Sequence();
      // Count rays per target so repeated rays fan out perpendicularly from origin.
      const seenPerTarget = new Map();
      const totalsPerTarget = new Map();
      for (const a of assignments) {
        const id = a.target.id;
        totalsPerTarget.set(id, (totalsPerTarget.get(id) ?? 0) + 1);
      }

      // Cap concurrent JB2A <video> instances to 10; excess rays use lightweight vector shapes.
      const oc = originTok.center;
      const gSize = Number(canvas.grid?.size || 100);
      for (let i = 0; i < assignments.length; i++) {
        const tgt = assignments[i].target;
        if (!tgt?.center) continue;
        const idx = seenPerTarget.get(tgt.id) ?? 0;
        seenPerTarget.set(tgt.id, idx + 1);
        const totalForTgt = totalsPerTarget.get(tgt.id) ?? 1;
        const dx = tgt.center.x - oc.x, dy = tgt.center.y - oc.y;
        const rawDist = Math.hypot(dx, dy);
        const delayMs = i * 85;
        // Guard against zero-distance stretchTo (e.g. targeting self / same coordinates).
        if (rawDist < 4) {
          if (burstKey && i === 0) {
            seq.effect().file(burstKey).atLocation(tgt).scaleToObject(1.2).delay(delayMs).fadeOut(180);
          }
          continue;
        }
        const spread = totalForTgt > 1 ? ((idx / (totalForTgt - 1)) - 0.5) * Math.min(gSize * 0.5, 42) : 0;
        const startPos = {x: oc.x - (dy / rawDist) * spread, y: oc.y + (dx / rawDist) * spread};
        if (rayKey && i < 10) {
          seq.effect()
            .file(rayKey)
            .atLocation(startPos)
            .stretchTo(tgt)
            .delay(delayMs)
            .fadeOut(140);
        } else {
          const nx = -dy / rawDist * 4, ny = dx / rawDist * 4;
          seq.effect()
            .atLocation({x: 0, y: 0})
            .shape('polygon', {
              points: [[startPos.x + nx, startPos.y + ny], [tgt.center.x + nx, tgt.center.y + ny], [tgt.center.x - nx, tgt.center.y - ny], [startPos.x - nx, startPos.y - ny]],
              fillColor: '#ff7b29', fillAlpha: 0.85, lineSize: 0
            })
            .delay(delayMs)
            .duration(420)
            .fadeIn(60)
            .fadeOut(180);
        }
      }

      if (burstMode !== 'off' && burstTok?.center) {
        const delayMs = Math.min(assignments.length * 85 + 120, 1200);
        if (burstKey) {
          seq.effect().file(burstKey).atLocation(burstTok).scaleToObject(1.5).delay(delayMs).fadeOut(200);
        } else {
          seq.effect()
            .atLocation(burstTok)
            .shape('circle', {radius: gSize * 0.65, fillColor: burstMode === 'temp' ? '#7fe6b8' : '#ffd27d', fillAlpha: 0.45, lineSize: 2, lineColor: '#ff9d57'})
            .delay(delayMs)
            .duration(520)
            .fadeIn(80)
            .fadeOut(260);
        }
      }
      await pyroWithTimeout(seq.play({local: !publicCast}), 2500);
    } catch (error) {
      console.warn('Pyromancer Scorching Ray | Sequencer VFX unavailable', error);
    }
  }

  function destroy() {
    if (dead) return Promise.resolve();
    dead = true;
    if (frame !== null) cancelAnimationFrame(frame);
    svg.remove();
    window.removeEventListener('resize', refresh);
    for (const [ev, id] of hooks) Hooks.off(ev, id);
    return Promise.resolve();
  }

  async function igniteEnemies(igniteMap) {
    if (dead || !pyroState.applyBurning || !canAnimate() || !pyroSceneReady() || !igniteMap?.size) return;
    const flameKey = availableKey(['jb2a.flames.orange.03.2x1', 'jb2a.flames.orange.03.1x1', 'jb2a.flames.02.orange']);
    const gSize = Number(canvas.grid?.size || 100);
    let count = 0;
    for (const entry of igniteMap.values()) {
      const tgt = liveToken(entry.target);
      if (!tgt || entry.fireHits < 1 || count >= 8) continue;
      count++;
      const burnName = `fantik-pyro-burn-${tgt.document?.uuid ?? tgt.id}`;
      try { await pyroWithTimeout(Sequencer.EffectManager.endEffects({name: burnName, sceneId: pyroScene}), 800); } catch {}
      try {
        const tokW = Number(tgt.w) || gSize, tokH = Number(tgt.h) || gSize;
        const tokHUnits = tokH / gSize;
        const seq = new Sequence();
        // Pure non-spinning burning along the bottom ~160° arc (~35% of token height), masked to token silhouette.
        if (flameKey) {
          const ef = seq.effect().file(flameKey).attachTo(tgt)
            .size({width: tokW * 1.18, height: tokH * 0.56})
            .spriteOffset({y: tokHUnits * 0.28}, {gridUnits: true})
            .playbackRate(0.55).opacity(0.88)
            .duration(600000).name(burnName).fadeIn(350).fadeOut(450);
          if (typeof ef.mask === 'function') ef.mask(tgt);
        } else {
          seq.effect().attachTo(tgt)
            .spriteOffset({y: tokHUnits * 0.30}, {gridUnits: true})
            .shape('ellipse', {width: tokW * 0.98, height: tokH * 0.35, fillColor: '#ff6a1a', fillAlpha: 0.45, lineSize: 1.5, lineColor: '#ffb347'})
            .duration(600000).name(burnName).fadeIn(350).fadeOut(450);
        }
        Promise.resolve(seq.play({local: !publicCast})).catch(err => console.warn('Pyromancer Ignite | Burn VFX', err));
      } catch (err) { console.warn('Pyromancer Ignite | Burn VFX', err); }
    }
  }

  refresh();
  return {refresh, destroy, clear: () => { lastMarkers = ''; lastLines = ''; markersEl.innerHTML = ''; linesEl.innerHTML = ''; return Promise.resolve(); }, fireVolley, igniteEnemies};
}
