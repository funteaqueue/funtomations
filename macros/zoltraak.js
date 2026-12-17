// Золтрак v1.0 · макрос для Варлока Великого Древнього (Foundry VTT 14 / dnd5e 6).
// 3 режими: Золтрак (240 ft, силовий), Психічний (90 ft, крізь перешкоди), Епічний (240 ft, Аркана / force ×N).
// Розширений крит 17+ подвоює кубики, Харизму та БМ. Підсилення чарунками та Sorcery Points.
const ZOL_LOCK = Symbol.for('fantik.zoltraak.running');
if (globalThis[ZOL_LOCK]) {
  const prev = globalThis[ZOL_LOCK];
  if (typeof prev.cancel === 'function' && prev.phase === 'plan') {
    prev.cancel();
    await Promise.resolve();
  } else {
    ui.notifications.warn('Золтрак уже активний. Заверши поточний каст або натисни Esc.');
    return;
  }
}

const zolRun = {stop:false, phase:'init', cancel:null};
globalThis[ZOL_LOCK] = zolRun;

const zolEsc = value => String(value ?? '').replace(/[&<>"']/g, c => ({
  '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;'
}[c]));

const ZOL_MODES = {
  zoltraak: {
    label: 'Золтрак',
    short: 'Золтрак',
    damageLabel: 'Силовий',
    mechType: 'force',
    rangeFt: 240,
    rangeM: 72,
    merged: false,
    accent: '#7de8e0',
    accentSoft: '#223842',
    border: '#67569e',
    glow: '#8e74e8',
    vfx: '#7de8e0',
    tag: 'СИЛОВИЙ'
  },
  psychic: {
    label: 'Психічний Золтрак',
    short: 'Психічний',
    damageLabel: 'Психічний',
    mechType: 'psychic',
    rangeFt: 90,
    rangeM: 27,
    merged: false,
    pierce: true,
    accent: '#f080e8',
    accentSoft: '#3b2142',
    border: '#934a9e',
    glow: '#d85ce0',
    vfx: '#f080e8',
    tag: 'ПСИХІЧНИЙ · КРІЗЬ ПЕРЕШКОДИ'
  },
  epic: {
    label: 'Епічний Золтрак',
    short: 'Епічний',
    damageLabel: 'Аркана',
    mechType: 'force',
    rangeFt: 240,
    rangeM: 72,
    merged: true,
    accent: '#cbb5ff',
    accentSoft: '#302454',
    border: '#8e72db',
    glow: '#b594ff',
    vfx: '#c8b2ff',
    tag: 'АРКАНА · ЕПІЧНИЙ'
  }
};

let zolUI, zolVisual, zolScene, zolOldTargets = [], zolTeardown;
let zolCaster, zolCasterToken, zolSpell, zolActivity, zolState;
let zolPrefSave = Promise.resolve();
const zolPendingMessages = [];
const zolRecoveryRolls = [];

try {
  const casterChoice = await zolResolveCaster();
  if (!casterChoice) return;
  ({caster: zolCaster, token: zolCasterToken} = casterChoice);
  zolScene = globalThis.canvas?.ready ? canvas.scene?.id : null;
  zolOldTargets = [...(game.user.targets ?? [])].map(t => t.id);
  zolResolveBinding();

  const sources = zolSources();
  const spSources = zolDetectSpSources();
  const prefs = zolReadPrefs();

  zolState = {
    phase: 'plan',
    mode: prefs.mode,
    casts: 1,
    addProf: prefs.addProf,
    slot1: 'none',
    spMode: 'none', // 'none' | 'beam' | 'slot2'
    slot2: 'none',
    spSourceId: spSources[0]?.id ?? 'manual',
    spSources,
    manualExtraBeams: 0,
    critThreshold: 17,
    checkAC: true,
    acBonus: 0,
    attackMode: 'normal',
    ability: sources[0]?.value ?? '',
    sources,
    manualAttack: '',
    manualCha: '',
    manualProf: '',
    consume: false,
    resources: 'none',
    overrideRange: false,
    effects: true,
    castId: foundry.utils.randomID(),
    privacy: zolPrivacy(),
    hover: null,
    queue: [] // array of {target, mode}
  };

  zolRun.phase = 'plan';
  zolUI = zolCreateUI();
  zolRun.cancel = () => zolUI?.signal({action: 'end'});
  try { zolVisual = zolCreateVisual(); }
  catch (error) { console.warn('Золтрак | Scene overlay unavailable', error); }

  zolTeardown = Hooks.on('canvasTearDown', () => {
    zolRun.stop = true;
    void zolVisual?.abort();
    zolUI?.signal({action: 'end'});
  });

  zolRefresh();

  while (!zolRun.stop) {
    const choice = await zolUI.wait();
    if (!choice || choice.action === 'end') break;

    if (choice.action === 'undo') {
      zolState.queue.pop();
      zolState.hover = null;
      zolRefresh();
      continue;
    }

    if (choice.action === 'removeTarget') {
      const idx = zolState.queue.findLastIndex(q => q.target.id === choice.target.id);
      if (idx >= 0) {
        zolState.queue.splice(idx, 1);
        zolRefresh();
      }
      continue;
    }

    if (choice.action === 'add') {
      const status = zolTargetStatus(choice.target);
      if (!status.allowed) continue;
      const maxShots = zolMaxShots();
      const remaining = Math.max(0, maxShots - zolState.queue.length);
      if (!remaining) {
        zolUI.hint('Усі постріли вже призначено. Натисни «Випустити» або ПКМ щоб зняти.');
        continue;
      }
      const addCount = Math.min(remaining, Math.max(1, Number(choice.count) || 1));
      for (let i = 0; i < addCount; i++) {
        zolState.queue.push({target: choice.target, mode: zolState.attackMode});
      }
      zolRefresh();
      continue;
    }

    if (choice.action !== 'fire' && choice.action !== 'untargeted' && choice.action !== 'cardOnly') continue;

    const cardOnly = choice.action === 'cardOnly';
    const untargeted = choice.action === 'untargeted';

    let planShots = [];
    if (!cardOnly) {
      const attackData = zolAttackData();
      if (!attackData) {
        zolUI.hint('Вкажи джерело заклять або ручний бонус атаки в ⚙.');
        continue;
      }
      const damageMods = zolDamageMods();
      if (!damageMods) {
        zolUI.hint('Вкажи модифікатор Харизми у ⚙.');
        continue;
      }

      if (untargeted) {
        zolState.queue.length = 0;
        zolState.hover = null;
        const count = zolMaxShots();
        for (let i = 0; i < count; i++) planShots.push({target: null, mode: zolState.attackMode});
      } else {
        if (!zolState.queue.length) {
          zolUI.hint('Спочатку обери цілі на сцені або натисни «Без цілі».');
          continue;
        }
        if (!zolSceneReady()) {
          zolUI.hint('Сцена недоступна. Використай «Без цілі» або «Лише картка в чат».');
          continue;
        }
        const invalid = [];
        for (const item of zolState.queue) {
          const live = canvas.tokens.get(item.target.id);
          if (!live?.actor || !live.isVisible) { invalid.push(item.target.name); continue; }
          if (!zolTargetStatus(live).allowed) { invalid.push(`${live.name} (поза радіусом)`); continue; }
          planShots.push({target: live, mode: item.mode});
        }
        if (invalid.length) {
          zolUI.hint(`Недоступні цілі: ${[...new Set(invalid)].join(', ')}. Увімкни «Ігнорувати відстань» або зніми їх.`);
          continue;
        }
      }
    }

    zolState.phase = 'rolling';
    zolRun.phase = 'rolling';
    zolRefresh();

    if (!await zolConsume()) {
      zolState.phase = 'plan';
      zolRun.phase = 'plan';
      zolRefresh();
      continue;
    }

    // Scene change during consumption must not discard a paid cast.
    if (zolRun.stop || !zolSceneReady()) {
      planShots = planShots.map(s => ({...s, target: null}));
    }

    if (cardOnly) {
      await zolVisual?.clear();
      await zolPublish([], {cardOnly: true});
      break;
    }

    if (untargeted || !planShots.some(s => s.target)) {
      await zolVisual?.clear();
    } else {
      const uniqueIds = [...new Set(planShots.map(s => s.target?.id).filter(Boolean))];
      zolSetTargets(uniqueIds);
    }

    const attackData = zolAttackData();
    const damageMods = zolDamageMods();
    const critThreshold = zolCritThreshold();
    const modeInfo = ZOL_MODES[zolState.mode];
    const beamStack = modeInfo.merged ? zolBeamsPerCast() : 1;

    // 1. Evaluate attack rolls immediately (<2ms) so we know exact dice counts & DSN batch timing.
    const rawAttacks = [];
    for (const shot of planShots) {
      rawAttacks.push(await zolEvaluateAttack(attackData, shot.mode, critThreshold));
    }

    // Build live self-calibrating dice-sync controller spanning BOTH Attack AND Damage dice + 1 final wave!
    let resolveDiceDone;
    const timing = zolEstimateDiceTiming(rawAttacks, planShots, beamStack, critThreshold);
    const diceSync = {
      done: false,
      atkDone: false,
      startedAt: Date.now(),
      lastBatchAt: Date.now(),
      completedBatches: 0,
      totalBatches: Math.max(1, timing.totalBatches),
      msPerBatch: timing.perBatchMs || 5200,
      timing,
      waitDone: new Promise(resolve => { resolveDiceDone = resolve; }),
      onBatchDone() {
        const now = Date.now();
        this.completedBatches++;
        this.lastBatchAt = now;
        const measured = (now - this.startedAt) / this.completedBatches;
        if (Number.isFinite(measured) && measured >= 600) {
          this.msPerBatch = Math.max(800, Math.min(15000, measured));
        }
      },
      setDamageBatches(exactDmgBatches) {
        this.atkDone = true;
        this.totalBatches = Math.max(this.completedBatches, this.completedBatches + exactDmgBatches);
      },
      remainingMs() {
        if (this.done || !this.timing.enabled) return 0;
        const now = Date.now();
        if (this.completedBatches > 0) {
          const leftBatches = Math.max(0, this.totalBatches - this.completedBatches);
          if (!leftBatches) return 0;
          const inCurrent = Math.min(this.msPerBatch * 0.85, Math.max(0, now - this.lastBatchAt));
          return Math.max(400, Math.round(leftBatches * this.msPerBatch - inCurrent));
        }
        return Math.max(800, Math.round((this.startedAt + this.timing.estimatedMs) - now));
      },
      markDone() {
        if (this.done) return;
        this.done = true;
        resolveDiceDone?.();
      }
    };

    // Start the Zoltraak cutscene immediately in parallel with 3D dice!
    // The chat card still waits strictly until every 3D die resolves.
    zolUI?.destroy();
    await zolVisual?.clear();
    if (planShots.some(s => s.target) && zolCasterToken && zolSceneReady()) {
      void Promise.resolve(zolVisual?.fire(zolCasterToken, planShots, zolState.mode, zolBeamsPerCast(), diceSync))
        .catch(vfxError => console.warn('Золтрак | Animation error', vfxError));
    }

    let attacks, meta, resolvedDamages;
    try {
      attacks = await zolResolveDiceGroup(rawAttacks, 'Атака', diceSync);
      zolRecoveryRolls.push(...attacks);

      // 2. Check each attack against target AC (crit 17+ always hits, nat 1 always misses)
      //    and roll damage ONLY for hitting (or untargeted / unknown-AC) shots!
      const rawDamages = [];
      const dmgSlotIdx = [];
      meta = [];
      for (let i = 0; i < planShots.length; i++) {
        const attack = attacks[i];
        const targetAC = zolTargetAC(planShots[i].target);
        const check = zolCheckHit(attack, targetAC, critThreshold);
        meta.push({...check, targetAC});
        if (check.hit !== false) {
          const damage = await zolEvaluateDamage({
            beamStack,
            critical: check.critical,
            chaMod: damageMods.cha,
            profBonus: zolState.addProf ? damageMods.prof : 0,
            mechType: modeInfo.mechType
          });
          rawDamages.push(damage);
          dmgSlotIdx.push(i);
        }
      }
      const exactDmgBatches = rawDamages.length ? zolBuildDisplayBatches(rawDamages).length : 0;
      diceSync.setDamageBatches(exactDmgBatches);
      const dsnDamages = rawDamages.length ? await zolResolveDiceGroup(rawDamages, 'Шкода', diceSync) : [];
      zolRecoveryRolls.push(...dsnDamages);
      resolvedDamages = new Array(planShots.length).fill(null);
      for (let k = 0; k < dmgSlotIdx.length; k++) {
        resolvedDamages[dmgSlotIdx[k]] = dsnDamages[k] ?? null;
      }
    } finally {
      // Signal cutscene that BOTH Attack & Damage 3D dice have settled so the final climactic wave fires!
      diceSync.markDone();
    }

    const rows = planShots.map((shot, i) => ({
      id: foundry.utils.randomID(),
      index: i + 1,
      target: shot.target,
      mode: shot.mode,
      attack: attacks[i],
      damage: resolvedDamages[i],
      natural: meta[i].natural,
      critical: meta[i].critical,
      hit: meta[i].hit,
      targetAC: meta[i].targetAC,
      beamStack
    }));

    // 3. Reveal card ONLY after all dice have resolved.
    await zolPublish(rows, {cardOnly: false});
    zolRecoveryRolls.length = 0;
    break;
  }
} catch (error) {
  console.error('Золтрак', error);
  ui.notifications.error(`Золтрак: ${error.message ?? error}`);
  if (zolRecoveryRolls.length && !error.zolDeliveryCancelled) {
    try {
      await zolSend({
        speaker: zolSpeaker(),
        rolls: [...zolRecoveryRolls],
        ...zolState.privacy,
        content: '<p>Золтрак · збережені кидки</p>',
        flags: {'dice-so-nice': {skip: true}}
      });
    } catch (saveError) {
      console.error('Золтрак | Unpublished rolls', zolRecoveryRolls, saveError);
    }
  }
} finally {
  try { zolUI?.destroy(); } catch (error) { console.warn(error); }
  try { await zolVisual?.destroy(); } catch (error) { console.warn(error); }
  try { if (zolTeardown != null) Hooks.off('canvasTearDown', zolTeardown); } catch {}
  try { if (zolSceneReady()) zolSetTargets(zolOldTargets.filter(id => canvas.tokens.get(id))); } catch {}
  await zolPrefSave;
  if (globalThis[ZOL_LOCK] === zolRun) delete globalThis[ZOL_LOCK];
}

// --- Preferences & environment helpers ---

function zolReadPrefs() {
  try {
    const raw = game.user.getFlag?.('world', 'fantikZoltraakPrefs');
    const mode = raw && Object.hasOwn(ZOL_MODES, raw.mode) ? raw.mode : 'zoltraak';
    const addProf = typeof raw?.addProf === 'boolean' ? raw.addProf : true;
    return {mode, addProf};
  } catch {
    return {mode: 'zoltraak', addProf: true};
  }
}

function zolSavePrefs() {
  const payload = {mode: zolState.mode, addProf: !!zolState.addProf};
  zolPrefSave = zolPrefSave
    .then(() => game.user.setFlag?.('world', 'fantikZoltraakPrefs', payload))
    .catch(error => console.warn('Золтрак | Could not save preferences', error));
}

function zolSetting(namespace, key, fallback) {
  try { return game.settings.get(namespace, key) ?? fallback; } catch { return fallback; }
}
function zolSceneReady() { return !!(zolScene && globalThis.canvas?.ready && canvas.scene?.id === zolScene); }
function zolSetTargets(ids) {
  if (zolSceneReady()) {
    try { canvas.tokens.setTargets(ids, {mode: 'replace'}); }
    catch (e) { console.warn('Золтрак | Targets', e); }
  }
}
function zolRetained(r) { return r.active !== false && !r.discarded; }
function zolNatural(roll) { return roll?.dice?.find(d => d.faces === 20)?.results.find(zolRetained)?.result; }
function zolPrivacy() {
  const data = {};
  ChatMessage.applyMode(data);
  return {whisper: data.whisper ?? [], blind: !!data.blind};
}
function zolMaySee() {
  return !zolState.privacy.blind || zolState.privacy.whisper.some(u => (u.id ?? u) === game.user.id);
}
function zolSpeaker() {
  return ChatMessage.getSpeaker(zolCaster ? {
    actor: zolCaster,
    ...(zolCasterToken ? {token: zolCasterToken.document, scene: zolCasterToken.document.parent} : {})
  } : {alias: game.user.name});
}

async function zolResolveCaster() {
  const controlled = (globalThis.canvas?.tokens?.controlled ?? []).filter(t => t.actor);
  if (controlled.length === 1) return {caster: controlled[0].actor, token: controlled[0]};
  if (controlled.length > 1) {
    const selected = await foundry.applications.api.DialogV2.wait({
      window: {title: 'Золтрак · заклинач'},
      content: `<select name="caster">${controlled.map((t, i) => `<option value="${i}">${zolEsc(t.name)}</option>`).join('')}<option value="manual">Без персонажа</option></select>`,
      buttons: [
        {action: 'choose', label: 'Обрати', default: true, callback: (_e, b) => b.form.elements.caster.value},
        {action: 'cancel', label: 'Скасувати', callback: () => null}
      ],
      rejectClose: false
    });
    if (selected == null) return null;
    if (selected === 'manual') return {caster: null, token: null};
    const token = controlled[Number(selected)];
    return {caster: token.actor, token};
  }
  const caster = game.user.character ?? null;
  const tokens = (globalThis.canvas?.tokens?.placeables ?? []).filter(t => t.actor === caster && t.isVisible);
  return {caster, token: tokens.length === 1 ? tokens[0] : null};
}

function zolResolveBinding() {
  if (!zolCaster) return;
  const supplied = typeof item !== 'undefined' ? item : null;
  const suppliedActivity = typeof activity !== 'undefined' ? activity : null;
  const matches = Array.from(zolCaster.items ?? []).filter(i =>
    i.system?.identifier === 'zoltraak'
    || i.system?.identifier === 'eldritch-blast'
    || /^(zoltraak|золтрак|eldritch blast|потойбічний розряд|містичний заряд)$/i.test(i.name ?? '')
  );
  zolSpell = supplied?.actor?.uuid === zolCaster.uuid ? supplied : matches.length === 1 ? matches[0] : null;
  const activities = Array.from(zolSpell?.system?.activities?.values?.() ?? []);
  const attacks = activities.filter(a => a.type === 'attack');
  zolActivity = suppliedActivity?.item?.uuid === zolSpell?.uuid && suppliedActivity?.actor?.uuid === zolCaster.uuid
    ? suppliedActivity : attacks.length === 1 ? attacks[0] : null;
}

function zolSources() {
  if (!zolCaster) return [];
  const explicit = zolActivity?.attack?.ability || zolSpell?.system?.ability;
  const keys = new Set();
  if (explicit && zolCaster.system?.abilities?.[explicit]) keys.add(explicit);
  else {
    const configured = zolCaster.system?.attributes?.spellcasting;
    if (configured) keys.add(configured);
    for (const cls of Object.values(zolCaster.spellcastingClasses ?? {})) {
      const key = cls.spellcasting?.ability ?? cls.system?.spellcasting?.ability;
      if (key) keys.add(key);
    }
    if (!keys.size && zolCaster.system?.abilities?.cha) keys.add('cha');
  }
  const labels = {int:'Інтелект', wis:'Мудрість', cha:'Харизма', str:'Сила', dex:'Спритність', con:'Статура'};
  return [...keys].filter(k => zolCaster.system?.abilities?.[k]).map(value => ({value, label: labels[value] ?? value}));
}

function zolDetectSpSources() {
  if (!zolCaster) return [];
  const out = [];
  const rx = /sorcery|font[\s_-]*of[\s_-]*magic|сорсері|чародій|метамаг/i;
  for (const it of Array.from(zolCaster.items ?? [])) {
    const uses = it.system?.uses;
    const max = Number(uses?.max);
    if (!Number.isFinite(max) || max <= 0) continue;
    if (rx.test(it.name ?? '') || rx.test(it.system?.identifier ?? '')) {
      const val = Number.isFinite(Number(uses.value)) ? Number(uses.value) : Math.max(0, max - Number(uses.spent ?? 0));
      out.push({id: `item:${it.id}`, kind: 'item', itemId: it.id, label: `${it.name} (${val}/${max})`});
    }
  }
  for (const key of ['primary', 'secondary', 'tertiary']) {
    const res = zolCaster.system?.resources?.[key];
    if (!res) continue;
    const max = Number(res.max);
    if (Number.isFinite(max) && max > 0 && rx.test(res.label ?? '')) {
      out.push({id: `res:${key}`, kind: 'resource', key, label: `${res.label} (${Number(res.value) || 0}/${max})`});
    }
  }
  return out;
}

// --- Scaling, formulas & rolls ---

function zolSlotLevel(slotKey) {
  if (!slotKey || slotKey === 'none') return 0;
  if (slotKey === 'pact') return Math.max(1, Math.min(9, Number(zolCaster?.system?.spells?.pact?.level) || 5));
  const m = /^spell([1-9])$/.exec(slotKey);
  return m ? Number(m[1]) : 0;
}

function zolBeamsPerCast() {
  const s1 = zolSlotLevel(zolState.slot1);
  const spBonus = zolState.spMode === 'beam' ? 1 : zolState.spMode === 'slot2' ? zolSlotLevel(zolState.slot2) : 0;
  const extra = Math.max(0, Math.min(20, Math.floor(Number(zolState.manualExtraBeams) || 0)));
  return 5 + s1 + spBonus + extra;
}

function zolMaxShots() {
  const casts = Math.max(1, Math.min(5, Number(zolState.casts) || 1));
  return ZOL_MODES[zolState.mode].merged ? casts : casts * zolBeamsPerCast();
}

function zolCritThreshold() {
  const n = Math.floor(Number(zolState.critThreshold));
  return Number.isFinite(n) ? Math.max(2, Math.min(20, n)) : 17;
}

function zolAttackData() {
  try {
    if (!zolCaster || !zolState.sources.length) {
      if (String(zolState.manualAttack).trim() === '') return null;
      const bonus = Number(zolState.manualAttack);
      return Number.isSafeInteger(bonus) ? {parts: [String(bonus)], data: {}, options: {}} : null;
    }
    const ability = zolState.ability;
    if (!ability) return null;
    let data = zolCaster.getRollData();
    data = {...data, mod: zolCaster.system.abilities[ability].mod, roll: {type: 'attack', ability, actionType: 'rsak'}};
    const fields = game.dnd5e?.dataModels?.shared?.D20RollModificationField;
    let options = {};
    if (fields?.combineFields) {
      options = fields.combineFields(
        zolCaster.system,
        [`abilities.${ability}.attack.roll`, 'rolls.attack', 'rolls.attack.rsak'],
        {rules: {category: 'attack', actor: zolCaster, item: zolSpell ?? undefined, rollData: data}}
      );
    }
    let parts;
    if (zolActivity?.getAttackData) {
      ({parts, data} = zolActivity.getAttackData({ability}));
    } else {
      const prof = zolCaster.system.attributes?.prof;
      const proficiency = typeof prof === 'object' ? prof.term : prof;
      if (proficiency == null || !Number.isFinite(Number(data.mod))) throw new Error('Невідомий бонус атаки');
      parts = [String(data.mod), String(proficiency), options.bonus].filter(p => p != null && p !== '');
      zolCaster.addConditionRollReduction?.(parts, data);
    }
    const manual = String(zolState.manualAttack).trim();
    if (manual !== '' && Number.isSafeInteger(Number(manual))) {
      parts = [...parts, manual];
    }
    return {parts, data, options};
  } catch (error) {
    console.warn('Золтрак | Automatic attack unavailable', error);
    const bonus = String(zolState.manualAttack).trim();
    return bonus !== '' && Number.isSafeInteger(Number(bonus)) ? {parts: [bonus], data: {}, options: {}} : null;
  }
}

function zolDamageMods() {
  if (zolCaster) {
    const chaRaw = zolCaster.system?.abilities?.cha?.mod ?? zolCaster.system?.abilities?.[zolState.ability]?.mod;
    const profObj = zolCaster.system?.attributes?.prof;
    const profRaw = typeof profObj === 'object' ? (profObj.flat ?? Number(profObj.term)) : profObj;
    const cha = Number.isFinite(Number(chaRaw)) ? Number(chaRaw) : Number(zolState.manualCha);
    const prof = Number.isFinite(Number(profRaw)) ? Number(profRaw) : Number(zolState.manualProf || 0);
    if (!Number.isFinite(cha)) return null;
    return {cha, prof: Number.isFinite(prof) ? prof : 0};
  }
  const cha = String(zolState.manualCha).trim() === '' ? 0 : Number(zolState.manualCha);
  const prof = String(zolState.manualProf).trim() === '' ? 0 : Number(zolState.manualProf);
  if (!Number.isFinite(cha) || !Number.isFinite(prof)) return null;
  return {cha, prof};
}

async function zolEvaluateAttack(info, mode, critThreshold) {
  let {advantage, disadvantage} = info.options ?? {};
  if (mode !== 'auto') {
    advantage = mode === 'adv';
    disadvantage = mode === 'dis';
  }
  const options = {
    ...(info.options ?? {}),
    advantage: !!advantage,
    disadvantage: !!disadvantage,
    criticalSuccess: critThreshold,
    criticalFailure: 1,
    elvenAccuracy: !!zolCaster?.getFlag?.('dnd5e', 'elvenAccuracy')
      && ['dex', 'int', 'wis', 'cha'].includes(zolState.ability)
  };
  const Class = CONFIG.Dice?.D20Roll;
  const formula = ['1d20', ...info.parts].join(' + ');
  if (Class) return new Class(formula, info.data, options).evaluate();
  const die = advantage && !disadvantage ? '2d20kh1' : disadvantage && !advantage ? '2d20kl1' : '1d20';
  return new Roll([die, ...info.parts].join(' + '), info.data).evaluate();
}

async function zolEvaluateDamage({beamStack, critical, chaMod, profBonus, mechType}) {
  const mult = beamStack * (critical ? 2 : 1);
  const parts = [`${mult}d10`];
  const chaVal = chaMod * mult;
  const profVal = profBonus * mult;
  const multTag = mult > 1 ? ` ×${mult}` : '';
  if (chaVal !== 0) parts.push(`${chaVal >= 0 ? '+' : '-'} ${Math.abs(chaVal)}[Хар${multTag}]`);
  if (profVal !== 0) parts.push(`${profVal >= 0 ? '+' : '-'} ${Math.abs(profVal)}[БМ${multTag}]`);
  const formula = parts.join(' ');
  const Damage = CONFIG.Dice?.DamageRoll ?? Roll;
  // Critical doubling (dice + CHA + PB) is explicitly baked into the formula above,
  // so pass isCritical:false to avoid DamageRoll doubling the d10s a second time.
  const options = Damage === Roll ? {} : {type: mechType, properties: ['mgc'], isCritical: false};
  return new Damage(formula, {}, options).evaluate();
}

// --- Resource cost & consumption ---

function zolResourcePlan() {
  const casts = Math.max(1, Math.min(5, Number(zolState.casts) || 1));
  const slotCounts = new Map();
  if (zolState.slot1 !== 'none') slotCounts.set(zolState.slot1, (slotCounts.get(zolState.slot1) ?? 0) + casts);
  if (zolState.spMode === 'slot2' && zolState.slot2 !== 'none') {
    slotCounts.set(zolState.slot2, (slotCounts.get(zolState.slot2) ?? 0) + casts);
  }
  const spCost = zolState.spMode !== 'none' ? casts : 0;
  return {slotCounts, spCost, hasCost: slotCounts.size > 0 || spCost > 0};
}

function zolSpAvailability() {
  if (!zolCaster || zolState.spSourceId === 'manual') return {ok: false, available: 0, target: null};
  if (zolState.spSourceId.startsWith('item:')) {
    const it = zolCaster.items?.get?.(zolState.spSourceId.slice(5));
    if (!it) return {ok: false, available: 0, target: null};
    const max = Number(it.system?.uses?.max);
    const spent = Number(it.system?.uses?.spent ?? 0);
    const val = Number.isFinite(Number(it.system?.uses?.value)) ? Number(it.system.uses.value) : Math.max(0, max - spent);
    return {ok: true, available: Number.isFinite(val) ? val : 0, spent: Number.isFinite(spent) ? spent : 0, kind: 'item', target: it};
  }
  if (zolState.spSourceId.startsWith('res:')) {
    const key = zolState.spSourceId.slice(4);
    const res = zolCaster.system?.resources?.[key];
    if (!res) return {ok: false, available: 0, target: null};
    return {ok: true, available: Number(res.value) || 0, kind: 'resource', key, target: res};
  }
  return {ok: false, available: 0, target: null};
}

function zolCanPay() {
  const plan = zolResourcePlan();
  if (!plan.hasCost) return {hasCost: false, ok: false, reason: 'Безкоштовний каст'};
  if (!zolCaster?.isOwner) return {hasCost: true, ok: false, reason: 'Немає доступу до ресурсів персонажа'};
  const issues = [];
  for (const [key, need] of plan.slotCounts) {
    const avail = Number(zolCaster.system?.spells?.[key]?.value);
    const label = key === 'pact' ? 'Пакт' : `${zolSlotLevel(key)} р.`;
    if (!Number.isFinite(avail) || avail < need) issues.push(`${label}: потрібно ${need}, є ${Number.isFinite(avail) ? avail : 0}`);
  }
  if (plan.spCost > 0) {
    const sp = zolSpAvailability();
    if (!sp.ok) issues.push(`SP: джерело не знайдено (потрібно ${plan.spCost})`);
    else if (sp.available < plan.spCost) issues.push(`SP: потрібно ${plan.spCost}, є ${sp.available}`);
  }
  return {hasCost: true, ok: !issues.length, reason: issues.join(' · ')};
}

function zolResourceSummary() {
  const plan = zolResourcePlan();
  if (!plan.hasCost) return '';
  const parts = [];
  for (const [key, need] of plan.slotCounts) {
    parts.push(`${need}× ${key === 'pact' ? 'Пакт' : `${zolSlotLevel(key)} р.`}`);
  }
  if (plan.spCost > 0) parts.push(`${plan.spCost} SP`);
  return parts.join(' + ');
}

async function zolConsume() {
  const plan = zolResourcePlan();
  if (!zolState.consume || !plan.hasCost) {
    zolState.resources = 'none';
    return true;
  }
  let attempted = false;
  try {
    const check = zolCanPay();
    if (!check.ok) throw new Error(check.reason || 'Недостатньо ресурсів для списання.');
    const actorPatch = {};
    for (const [key, need] of plan.slotCounts) {
      const avail = Number(zolCaster.system.spells[key].value);
      actorPatch[`system.spells.${key}.value`] = Math.max(0, avail - need);
    }
    let spItem = null, spItemPatch = null;
    if (plan.spCost > 0) {
      const sp = zolSpAvailability();
      if (sp.kind === 'resource') {
        actorPatch[`system.resources.${sp.key}.value`] = Math.max(0, sp.available - plan.spCost);
      } else if (sp.kind === 'item') {
        spItem = sp.target;
        spItemPatch = {'system.uses.spent': sp.spent + plan.spCost};
      }
    }
    attempted = true;
    if (Object.keys(actorPatch).length) {
      const updated = await zolCaster.update(actorPatch);
      if (!updated) throw new Error('Списання чарунок не підтверджено. Перевір ресурси вручну.');
    }
    if (spItem && spItemPatch) {
      const updated = await spItem.update(spItemPatch);
      if (!updated) throw new Error('Списання Sorcery Points не підтверджено. Перевір ресурси вручну.');
    }
    zolState.resources = 'spent';
    return true;
  } catch (error) {
    zolState.resources = attempted ? 'uncertain' : 'none';
    const keep = await foundry.applications.api.DialogV2.wait({
      window: {title: 'Золтрак · ресурси'},
      content: `<p>${zolEsc(error.message)}</p>`,
      buttons: [
        {action: 'continue', label: 'Кастувати без списання', default: true, callback: () => true},
        {action: 'cancel', label: 'Скасувати', callback: () => false}
      ],
      rejectClose: false
    });
    // Never retry an uncertain mutation.
    zolState.consume = false;
    return !!keep;
  }
}

// --- Dice So Nice lifecycle (resolve first, reveal card afterwards) ---

function zolDiceCap() {
  const value = Number(zolSetting('dice-so-nice', 'maxDiceNumber', 100));
  return Number.isFinite(value) && value > 1 ? Math.floor(value) - 1 : 99;
}

function zolTargetAC(target) {
  if (!zolState.checkAC || !target?.actor) return null;
  const raw = target.actor.system?.attributes?.ac?.value;
  if (raw == null || !Number.isFinite(Number(raw))) return null;
  return Number(raw) + (Number(zolState.acBonus) || 0);
}

function zolCheckHit(attack, targetAC, critThreshold) {
  const natural = zolNatural(attack);
  const critical = Number.isFinite(natural) && natural >= critThreshold;
  if (natural === 1) return {natural, critical: false, hit: targetAC != null ? false : null};
  if (critical) return {natural, critical: true, hit: targetAC != null ? true : null};
  if (targetAC != null && Number.isFinite(Number(attack?.total))) {
    return {natural, critical: false, hit: Number(attack.total) >= targetAC};
  }
  return {natural, critical: false, hit: null};
}

function zolEstimateDiceTiming(rawAttacks, planShots, beamStack, critThreshold) {
  const dsn = game.modules.get('dice-so-nice');
  const userCfg = game.user.getFlag?.('dice-so-nice', 'settings') ?? {};
  const enabled = !!(dsn?.active && game.dice3d?.showForRoll
    && userCfg.enabled !== false && userCfg.visibility !== 'none');
  const privacy = zolState.privacy;
  const publicRoll = !privacy.blind && !privacy.whisper.length;
  const localWait = enabled && zolMaySee() && (publicRoll || privacy.whisper.length > 0);
  const cap = zolDiceCap();
  const atkDice = rawAttacks.reduce((n, r) => n + (r.dice ?? []).reduce((m, d) => m + d.results.length, 0), 0);

  let interactive = false;
  try {
    if (publicRoll && game.dice3d?.pendingThrows?.shouldStampInteractive) {
      const probe = new ChatMessage({speaker: zolSpeaker(), rolls: [...rawAttacks], ...privacy});
      interactive = !!game.dice3d.pendingThrows.shouldStampInteractive(probe);
    }
  } catch {}

  let dmgDice = 0;
  if (interactive) {
    const critChance = Math.max(0.05, Math.min(0.95, (21 - critThreshold) / 20));
    const hitRate = zolState.checkAC && planShots.some(s => zolTargetAC(s.target) != null) ? 0.65 : 1.0;
    dmgDice = Math.round(rawAttacks.length * beamStack * (hitRate + critChance));
  } else {
    for (let i = 0; i < rawAttacks.length; i++) {
      const targetAC = zolTargetAC(planShots[i]?.target);
      const check = zolCheckHit(rawAttacks[i], targetAC, critThreshold);
      if (check.hit === false) continue;
      dmgDice += beamStack * (check.critical ? 2 : 1);
    }
  }

  if (!localWait || (!atkDice && !dmgDice)) {
    return {enabled: false, cap, atkDice, dmgDice, atkBatches: 0, dmgBatches: 0, totalBatches: 0, perBatchMs: 0, estimatedMs: 0, interactive};
  }

  const speed = Math.max(0.5, Math.min(5, Number(userCfg.speed) || 1));
  const forceMult = {weak: 0.88, medium: 1.0, strong: 1.14}[userCfg.throwingForce] ?? 1.0;
  // DSN queue.idle() waits for BOTH physics settle AND timeBeforeHide + fadeOut!
  const hideMs = userCfg.hideAfterRoll === false
    ? 0
    : Math.max(0, Math.min(4500, Number(userCfg.timeBeforeHide ?? 2000))) + 450;

  const batchTime = count => {
    if (count <= 0) return 0;
    const batches = Math.ceil(count / cap);
    let ms = 0;
    for (let b = 0; b < batches; b++) {
      const n = Math.min(cap, count - b * cap);
      ms += ((2800 + Math.min(1800, n * 35)) / speed) * forceMult + hideMs;
    }
    return ms;
  };

  const atkBatches = atkDice ? Math.ceil(atkDice / cap) : 0;
  const dmgBatches = dmgDice ? Math.ceil(dmgDice / cap) : 0;
  const totalBatches = atkBatches + dmgBatches;
  const estimatedMs = Math.round(batchTime(atkDice) + batchTime(dmgDice) + (interactive ? 2400 : 0));
  const perBatchMs = totalBatches ? Math.round(estimatedMs / totalBatches) : 0;
  return {enabled: true, cap, atkDice, dmgDice, atkBatches, dmgBatches, totalBatches, perBatchMs, estimatedMs, interactive};
}

function zolBuildDisplayBatches(rolls, skip = 0) {
  const cap = zolDiceCap();
  const totalDice = rolls.reduce((n, r) => n + (r.dice ?? []).reduce((m, d) => m + d.results.length, 0), 0);
  if (!skip && rolls.length === 1 && totalDice <= cap) return [rolls[0]];
  if (!Roll.fromTerms || !foundry.dice?.terms?.RollTerm?.fromData) return skip ? [] : [...rolls];
  // Group all dice by face count into single evaluated Die terms (no OperatorTerms needed).
  const byFaces = new Map();
  let seen = 0;
  for (const roll of rolls) {
    for (const die of roll.dice ?? []) {
      const start = Math.max(0, skip - seen);
      seen += die.results.length;
      if (start >= die.results.length) continue;
      if (!byFaces.has(die.faces)) byFaces.set(die.faces, {template: die, results: []});
      const entry = byFaces.get(die.faces);
      for (let i = start; i < die.results.length; i++) {
        entry.results.push({...die.results[i], hidden: false});
      }
    }
  }
  const batches = [];
  for (const {template, results} of byFaces.values()) {
    const base = typeof template.toJSON === 'function' ? template.toJSON() : {class: 'Die', faces: template.faces};
    for (let i = 0; i < results.length; i += cap) {
      const slice = results.slice(i, i + cap);
      const data = {...base, number: slice.length, modifiers: [], results: slice, evaluated: true};
      const term = foundry.dice.terms.RollTerm.fromData(data);
      batches.push(Roll.fromTerms([term], {...(rolls[0]?.options ?? {})}));
    }
  }
  return batches;
}

async function zolWaitQueue() {
  const queue = game.dice3d?.queue;
  if (!queue?.idle || !queue.nextAnimation) return;
  while (queue.nextAnimation._items?.length || queue.nextAnimation._isProcessing || queue.hiddenAnimationQueue?.length) {
    await new Promise(resolve => setTimeout(resolve, 32));
  }
  await queue.idle();
}

async function zolResolveDiceGroup(rolls, label, diceSync = null) {
  if (!rolls.length) return rolls;
  const dsn = game.modules.get('dice-so-nice');
  if (!dsn?.active || !game.dice3d?.showForRoll) return rolls;
  const privacy = zolState.privacy;
  const publicRoll = !privacy.blind && !privacy.whisper.length;
  // Pass a shallow copy of rolls: Foundry 14's ChatMessage DataModel cleans source.rolls in place.
  const probe = new ChatMessage({speaker: zolSpeaker(), rolls: [...rolls], ...privacy});
  const pending = game.dice3d.pendingThrows;

  if (publicRoll && pending?.shouldStampInteractive?.(probe)) {
    const id = foundry.utils.randomID();
    let complete, deleted;
    const wait = new Promise(resolve => { complete = resolve; });
    const hook = Hooks.on('diceSoNiceRollComplete', messageId => { if (messageId === id) complete(); });
    const removed = Hooks.on('deleteChatMessage', message => { if (message.id === id) { deleted = true; complete(); } });
    try {
      const message = await ChatMessage.create({
        _id: id,
        speaker: zolSpeaker(),
        rolls: [...rolls],
        ...privacy,
        content: `<p>Золтрак · ${zolEsc(label)}</p>`
      }, {keepId: true});
      if (!message) throw new Error('Не вдалося створити інтерактивний кидок.');
      zolPendingMessages.push(message);
      if (message.getFlag('dice-so-nice', 'interactiveThrow')?.state === 'pending' || pending.isPending(id)) {
        await wait;
      } else {
        await zolWaitQueue();
      }
      if (deleted) throw new Error('Кидок видалено. Каст завершено.');
      diceSync?.onBatchDone();
      const finalRolls = game.messages.get(id)?.rolls ?? message.rolls ?? rolls;
      const cap = zolDiceCap();
      const buckets = game.dice3d.pipeline?._buildRollList?.(finalRolls) ?? finalRolls;
      for (const bucket of buckets) {
        const count = bucket.dice.reduce((n, d) => n + d.results.length, 0);
        if (count > cap) {
          for (const batch of zolBuildDisplayBatches([bucket], cap)) {
            await game.dice3d.showForRoll(batch, game.user, true, null, false, null, zolSpeaker());
            await zolWaitQueue();
            diceSync?.onBatchDone();
          }
        }
      }
      return finalRolls;
    } finally {
      Hooks.off('diceSoNiceRollComplete', hook);
      Hooks.off('deleteChatMessage', removed);
    }
  }

  const viewers = publicRoll
    ? null
    : [...new Set([...privacy.whisper.map(u => u.id ?? u), ...(!privacy.blind ? [game.user.id] : [])])];
  if (!publicRoll && !viewers.length) return rolls;

  try {
    for (const batch of zolBuildDisplayBatches(rolls)) {
      await game.dice3d.showForRoll(batch, game.user, true, viewers, !zolMaySee(), null, zolSpeaker());
      if (zolMaySee()) await zolWaitQueue();
      diceSync?.onBatchDone();
    }
  } catch (error) {
    console.warn('Золтрак | Dice So Nice', error);
    ui.notifications.warn('3D-кубики недоступні; результати кидків збережено.');
  }
  return rolls;
}

// --- Card artwork, tooltips & rendering (Foundry 14 cleanHTML-safe) ---

function zolDieIcon(faces, stroke = '#d8d1ec') {
  const path = faces === 20
    ? 'M12 1 22 7 22 18 12 23 2 18 2 7ZM12 1 6 9 18 9ZM2 7 6 9 2 18M22 7 18 9 22 18M6 9 12 19 18 9M2 18 12 19 22 18M12 19 12 23'
    : 'M12 1 22 10 12 23 2 10ZM12 1 8 11 12 15 16 11ZM2 10 8 11M22 10 16 11M12 15 12 23';
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><path d="${path}" fill="none" stroke="${stroke}" stroke-width="1.25" stroke-linejoin="round"/></svg>`;
  return `<img alt="d${faces}" src="data:image/svg+xml,${encodeURIComponent(svg)}" style="display:inline-block;width:18px;height:18px;border:0;margin:0;vertical-align:middle;flex:none;">`;
}

function zolArt(mode) {
  const m = ZOL_MODES[mode];
  const core = mode === 'epic' ? '#f6f0ff' : m.accent;
  const secondary = mode === 'psychic' ? '#9f4ce0' : mode === 'epic' ? '#8c6aff' : '#7b63d9';
  const beams = mode === 'epic'
    ? `<g opacity=".9">
        <line x1="8" y1="50" x2="332" y2="50" stroke="${core}" stroke-width="4.5" stroke-opacity=".28"/>
        <line x1="20" y1="50" x2="320" y2="50" stroke="${core}" stroke-width="1.6"/>
        <path d="M44 20 142 46M44 80 142 54M296 20 198 46M296 80 198 54" stroke="${m.accent}" stroke-width="1.1" stroke-opacity=".7"/>
        <path d="M36 35 138 48M36 65 138 52M304 35 202 48M304 65 202 52" stroke="${secondary}" stroke-width=".9" stroke-opacity=".75"/>
      </g>`
    : mode === 'psychic'
      ? `<g fill="none">
          <path d="M58 14V86M282 14V86" stroke="#6f5388" stroke-width="1.5" stroke-dasharray="3 3" opacity=".65"/>
          <path d="M24 34Q96 22 144 45M24 66Q96 78 144 55M316 34Q244 22 196 45M316 66Q244 78 196 55" stroke="${m.accent}" stroke-width="1.2" opacity=".75"/>
          <path d="M16 50H134M206 50H324" stroke="${core}" stroke-width="1.4" stroke-dasharray="6 3" opacity=".85"/>
        </g>`
      : `<g fill="none">
          <path d="M26 24 132 45M18 50H128M26 76 132 55M314 24 208 45M322 50H212M314 76 208 55" stroke="${m.accent}" stroke-width="1.25" opacity=".72"/>
          <path d="M48 16 138 42M48 84 138 58M292 16 202 42M292 84 202 58" stroke="${secondary}" stroke-width=".9" opacity=".6"/>
        </g>`;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 340 100">
    <defs>
      <radialGradient id="za" cx=".5" cy=".5" r=".5"><stop stop-color="${m.glow}" stop-opacity=".42"/><stop offset=".6" stop-color="${secondary}" stop-opacity=".14"/><stop offset="1" stop-color="#141220" stop-opacity="0"/></radialGradient>
      <radialGradient id="ze" cx=".5" cy=".5" r=".5"><stop stop-color="${core}" stop-opacity=".95"/><stop offset=".55" stop-color="${m.accent}" stop-opacity=".5"/><stop offset="1" stop-color="#160f2b" stop-opacity="0"/></radialGradient>
    </defs>
    <ellipse cx="170" cy="50" rx="135" ry="48" fill="url(#za)"/>
    ${beams}
    <g fill="none" stroke="${secondary}" stroke-width="1">
      <circle cx="170" cy="50" r="42" stroke-opacity=".75"/>
      <circle cx="170" cy="50" r="37" stroke="${m.accent}" stroke-opacity=".55" stroke-dasharray="2 5"/>
      <rect x="142" y="22" width="56" height="56" stroke-opacity=".55"/>
      <rect x="142" y="22" width="56" height="56" transform="rotate(45 170 50)" stroke="${m.accent}" stroke-opacity=".6"/>
      <circle cx="170" cy="50" r="26" stroke="${m.accent}" stroke-opacity=".75"/>
      ${mode === 'epic' ? `<circle cx="170" cy="50" r="31" stroke="${core}" stroke-opacity=".45" stroke-dasharray="8 4"/>` : ''}
    </g>
    <path d="M145 50Q170 30 195 50Q170 70 145 50Z" fill="#0d0a1a" stroke="${m.accent}" stroke-width="1.5"/>
    <circle cx="170" cy="50" r="11.5" fill="url(#ze)"/>
    <circle cx="170" cy="50" r="10" fill="none" stroke="${core}" stroke-width=".9" stroke-opacity=".85"/>
    <path d="M170 40.5Q173 50 170 59.5Q167 50 170 40.5Z" fill="#0b0816" stroke="${core}" stroke-width=".6"/>
    <circle cx="166.5" cy="46.5" r="1.4" fill="#fff"/>
    <g fill="${core}" opacity=".85">
      <circle cx="170" cy="8" r="1.8"/><circle cx="170" cy="92" r="1.8"/>
      <circle cx="128" cy="50" r="1.8"/><circle cx="212" cy="50" r="1.8"/>
      <circle cx="140" cy="20" r="1.2"/><circle cx="200" cy="20" r="1.2"/>
      <circle cx="140" cy="80" r="1.2"/><circle cx="200" cy="80" r="1.2"/>
    </g>
  </svg>`;
  return `<img alt="${zolEsc(m.label)}" src="data:image/svg+xml,${encodeURIComponent(svg)}" style="display:block;width:100%;height:78px;object-fit:contain;border:0;margin:2px 0 4px;">`;
}

function zolTooltip(roll) {
  const dice = [...(roll.dice ?? [])];
  const formula = String(roll.formula ?? '');
  const parts = [];
  let cursor = 0;
  const values = die => die.results.map(r => zolRetained(r)
    ? zolEsc(r.result)
    : `<s style="opacity:.6;">${zolEsc(r.result)}</s>`
  ).join(' | ');
  for (const match of formula.matchAll(/\b\d*d(\d+)(?:[a-z]+(?:[<>=]+\d+|\d+)?)*/gi)) {
    const index = dice.findIndex(d => d.faces === Number(match[1]));
    if (index < 0) continue;
    const die = dice.splice(index, 1)[0];
    const label = die.faces === 20 && /k[hl]1\b/i.test(match[0]) ? '1d20' : match[0];
    parts.push(zolEsc(formula.slice(cursor, match.index)), `${zolEsc(label)}(${values(die)})`);
    cursor = match.index + match[0].length;
  }
  parts.push(zolEsc(formula.slice(cursor)), ` = <b>${zolEsc(roll.total)}</b>`);
  for (const die of dice) {
    parts.push(`<br>${zolEsc(die.expression ?? `d${die.faces}`)}(${values(die)})`);
  }
  return `<span style="overflow-wrap:anywhere;">${parts.join('')}</span>`;
}

function zolAnchor(roll, color, faces, fontSize = 15) {
  const anchor = roll.toAnchor({
    classes: ['inline-dsn-hidden'],
    dataset: {tooltipHtml: zolTooltip(roll)},
    attrs: {
      style: `display:inline-flex;align-items:center;gap:4px;color:${color};background:transparent;border:0;padding:0;font-weight:700;font-size:${fontSize}px;line-height:1.15;text-decoration:none;box-shadow:none;`
    }
  });
  anchor.innerHTML = `${zolDieIcon(faces, color)}<span>${zolEsc(roll.total)}</span>`;
  return anchor.outerHTML;
}

function zolGroupRows(rows) {
  const map = new Map();
  for (const r of rows) {
    const key = r.target ? (r.target.document?.uuid ?? r.target.id) : '__untargeted__';
    if (!map.has(key)) {
      map.set(key, {key, target: r.target, targetAC: r.targetAC ?? null, rows: [], totalDamage: 0, crits: 0, hits: 0, misses: 0});
    }
    const g = map.get(key);
    g.rows.push(r);
    if (r.hit === true) g.hits++;
    else if (r.hit === false) g.misses++;
    if (r.hit !== false && r.damage) g.totalDamage += Number(r.damage.total) || 0;
    if (r.critical && r.hit !== false) g.crits++;
  }
  return [...map.values()];
}

function zolCard(rows, {cardOnly = false} = {}) {
  const m = ZOL_MODES[zolState.mode];
  const casts = zolState.casts;
  const bpc = zolBeamsPerCast();
  const epic = m.merged;
  const headerRight = epic
    ? `${casts} КАСТ${casts === 1 ? '' : casts < 5 ? 'И' : 'ІВ'} · ×${bpc}`
    : `${casts} КАСТ${casts === 1 ? '' : casts < 5 ? 'И' : 'ІВ'} · ${rows.length || casts * bpc} ПР.`;
  const metaParts = [
    m.damageLabel,
    `${zolUnits().metric ? `${m.rangeM} м` : `${m.rangeFt} ft`}`,
    `Крит ${zolCritThreshold()}+`
  ];
  if (m.pierce) metaParts.push('крізь стіни');
  if (zolState.checkAC && Number(zolState.acBonus)) {
    const ab = Number(zolState.acBonus);
    metaParts.push(`AC ${ab > 0 ? `+${ab}` : ab}`);
  }
  const resText = zolResourceSummary();
  if (resText) metaParts.push(resText);

  const groups = zolGroupRows(rows);
  const totalDamage = groups.reduce((s, g) => s + g.totalDamage, 0);
  const totalCrits = groups.reduce((s, g) => s + g.crits, 0);
  const totalChecked = groups.reduce((s, g) => s + g.hits + g.misses, 0);
  const totalHits = groups.reduce((s, g) => s + g.hits, 0);

  let bodyHtml = '';
  if (cardOnly || !rows.length) {
    const mods = zolDamageMods();
    const stack = epic ? bpc : 1;
    const chaPart = mods ? (mods.cha * stack) : '?';
    const profPart = zolState.addProf && mods ? ` + ${mods.prof * stack} БМ` : '';
    bodyHtml = `<div style="border-top:1px solid #332c4f;padding-top:9px;margin-top:8px;text-align:center;color:#c9bfe0;font-size:11px;">
      ${epic ? `${casts}× (${stack}d10 + ${chaPart} Хар${profPart})` : `${casts * bpc}× (1d10 + ${chaPart} Хар${profPart})`}
    </div>`;
  } else {
    bodyHtml = groups.map(g => {
      const targetName = g.target?.name ?? 'Без цілі';
      const checked = (g.hits + g.misses) > 0;
      const critPart = g.crits ? ` · <span style="color:#79e8b3;">${g.crits}✦</span>` : '';
      const countBadge = checked
        ? `${g.hits}/${g.rows.length} вл.${critPart} · Σ ${g.totalDamage}`
        : `×${g.rows.length}${critPart} · Σ ${g.totalDamage}`;
      const badgeTitle = checked
        ? `Влучень: ${g.hits} із ${g.rows.length}${g.crits ? ` · Критів: ${g.crits}` : ''}`
        : (g.crits ? `Критів: ${g.crits}` : 'Сума шкоди по цілі');

      const rowsHtml = g.rows.map((r, idx) => {
        const isMiss = r.hit === false;
        const atkColor = r.natural === 1 ? '#ff8b9c' : r.critical ? '#79e8b3' : isMiss ? '#998db3' : '#ede7f8';
        const modeMark = r.mode === 'adv' ? '▲' : r.mode === 'dis' ? '▼' : '';
        const size = epic ? 20 : 15;
        let rightHtml;
        if (isMiss || !r.damage) {
          rightHtml = `<span style="color:#a8859a;font-size:11px;font-weight:600;white-space:nowrap;">✕ Промах</span>`;
        } else {
          const mark = r.critical
            ? `<span title="Крит (${r.natural})" style="color:#79e8b3;font-size:11px;font-weight:700;">✦</span>`
            : r.hit === true
              ? `<span title="Влучання" style="color:#79e8b3;font-size:11px;font-weight:700;">✓</span>`
              : r.natural === 1
                ? `<span title="Натуральна 1" style="color:#ff8b9c;font-size:11px;font-weight:700;">✕</span>`
                : '';
          rightHtml = `${mark}${zolAnchor(r.damage, m.accent, 10, size)}`;
        }
        return `<div style="display:flex;align-items:center;justify-content:space-between;gap:6px;padding:${isMiss ? '2px 0' : epic ? '5px 0' : '3px 0'};border-top:1px solid #26213c;${isMiss ? 'opacity:.52;' : ''}">
          <div style="display:flex;align-items:center;gap:5px;min-width:0;">
            <span style="color:#857aa8;font-size:10px;width:16px;flex:none;">${String(idx + 1).padStart(2, '0')}</span>
            ${zolAnchor(r.attack, atkColor, 20, isMiss ? Math.max(13, size - 2) : size)}
            ${modeMark ? `<span style="color:#9e92c4;font-size:9px;">${modeMark}</span>` : ''}
          </div>
          <div style="display:flex;align-items:center;gap:5px;">
            ${rightHtml}
          </div>
        </div>`;
      }).join('');

      return `<div style="border-top:1px solid #3a3159;padding-top:8px;margin-top:8px;">
        <div style="display:flex;align-items:baseline;justify-content:space-between;gap:6px;margin-bottom:4px;">
          <b style="font:14px/1.25 Georgia,serif;color:#f3eeff;overflow-wrap:anywhere;">${zolEsc(targetName)}</b>
          <span title="${zolEsc(badgeTitle)}" style="color:${m.accent};font-size:11px;font-weight:700;white-space:nowrap;">${countBadge}</span>
        </div>
        ${rowsHtml}
      </div>`;
    }).join('');

    if (groups.length > 1) {
      const hitSummary = totalChecked > 0
        ? `${totalHits}/${rows.length} вл.`
        : `${rows.length} ${epic ? 'постр.' : 'пр.'}`;
      bodyHtml += `<div style="display:flex;align-items:center;justify-content:space-between;gap:6px;border-top:1px solid #3a3159;margin-top:8px;padding-top:7px;font-size:11px;color:#b8add6;">
        <span>${hitSummary}${totalCrits ? ` · <b style="color:#79e8b3;">${totalCrits} крит.</b>` : ''}</span>
        <span style="color:${m.accent};font-weight:700;">Σ ${totalDamage}</span>
      </div>`;
    }
  }

  return `<section class="fantik-spell-card" style="box-sizing:border-box;overflow:hidden;background:#141220;color:#ede7f8;border:1px solid ${m.border};border-radius:9px;padding:12px;font:12px/1.4 sans-serif;">
    <div style="display:flex;align-items:center;justify-content:space-between;gap:6px;color:#a89ec7;font-size:9px;letter-spacing:1.1px;"><span>ZOLTRAAK</span><span style="white-space:nowrap;color:${m.accent};">${zolEsc(headerRight)}</span></div>
    ${zolArt(zolState.mode)}
    <div style="font:19px/1.2 Georgia,serif;text-align:center;color:#f5f0ff;margin:0 0 4px;">${zolEsc(m.label)}</div>
    <div style="color:${m.accent};font-size:10px;text-align:center;margin-bottom:4px;overflow-wrap:anywhere;">${zolEsc(metaParts.join(' · '))}</div>
    ${bodyHtml}
    <div data-fantik-damage style="margin-top:8px;"></div>
  </section>`;
}

async function zolPublish(rows, {cardOnly = false} = {}) {
  const native = game.modules.get('fantik-automations')?.active
    && Number(game.modules.get('fantik-automations').api?.spellCards?.version) >= 4;
  const groups = zolGroupRows(rows);
  const targetedGroups = groups.filter(g => g.target);
  const singleTarget = targetedGroups.length === 1 && groups.length === 1 ? targetedGroups[0] : null;
  const describeTarget = t => ({
    token: t.document.uuid,
    actor: t.actor.uuid,
    name: t.name,
    img: t.document.texture?.src ?? ''
  });
  const singleHitDamages = singleTarget ? singleTarget.rows.map(r => r.damage).filter(Boolean) : [];
  const targetDesc = singleTarget ? describeTarget(singleTarget.target) : null;

  // Native damage tray aggregates message.rolls, so bind type:'damage' with ONLY hitting damage rolls
  // when all shots target one creature. For 2+ targets, send compact GM-only per-target Apply cards below!
  const useNativeTray = !!(native && singleTarget && singleHitDamages.length && !cardOnly);
  const rolls = cardOnly
    ? []
    : useNativeTray
      ? singleHitDamages
      : rows.flatMap(r => r.damage ? [r.attack, r.damage] : [r.attack]);

  const history = rows.map(r => ({
    id: r.id,
    target: r.target ? {token: r.target.document.uuid, actor: r.target.actor.uuid, name: r.target.name} : null,
    mode: r.mode,
    critical: r.critical,
    hit: r.hit ?? null,
    beamStack: r.beamStack,
    attack: typeof r.attack?.toJSON === 'function' ? r.attack.toJSON() : r.attack,
    damage: r.damage ? (typeof r.damage.toJSON === 'function' ? r.damage.toJSON() : r.damage) : null
  }));

  const data = {
    speaker: zolSpeaker(),
    content: zolCard(rows, {cardOnly}),
    rolls: [...rolls],
    ...zolState.privacy,
    ...(useNativeTray ? {type: 'damage', system: {targets: [targetDesc]}} : {}),
    flags: {
      'dice-so-nice': {skip: true},
      ...(useNativeTray ? {'fantik-automations': {spellCard: {version: 2, targets: [targetDesc], damage: true}}} : {}),
      world: {
        fantikZoltraak: {
          version: 2,
          castId: zolState.castId,
          mode: zolState.mode,
          casts: zolState.casts,
          beamsPerCast: zolBeamsPerCast(),
          critThreshold: zolCritThreshold(),
          checkAC: zolState.checkAC,
          resources: zolState.resources,
          actor: zolCaster?.uuid ?? null,
          history
        }
      }
    }
  };

  await zolSend(data);

  // For multi-target barrages, give the GM compact 1-click native Apply cards per damaged target (whispered to GM).
  if (native && !cardOnly && targetedGroups.length > 1) {
    const gmIds = Array.from(game.users ?? []).filter(u => u.isGM).map(u => u.id);
    if (gmIds.length) {
      const m = ZOL_MODES[zolState.mode];
      for (const g of targetedGroups) {
        const hitDamages = g.rows.map(r => r.damage).filter(Boolean);
        if (!hitDamages.length) continue;
        const desc = describeTarget(g.target);
        const checked = (g.hits + g.misses) > 0;
        const stat = checked ? `${g.hits}/${g.rows.length} вл.` : `×${hitDamages.length}`;
        const gmContent = `<section class="fantik-spell-card" style="box-sizing:border-box;background:#141220;color:#ede7f8;border:1px solid ${m.border};border-radius:8px;padding:9px;font:12px/1.35 sans-serif;">
          <div style="display:flex;align-items:baseline;justify-content:space-between;gap:6px;margin-bottom:6px;">
            <b style="font:13px/1.2 Georgia,serif;color:#f5f0ff;overflow-wrap:anywhere;">${zolEsc(g.target.name)}</b>
            <span style="color:${m.accent};font-size:11px;font-weight:700;white-space:nowrap;">${zolEsc(stat)} · Σ ${g.totalDamage}</span>
          </div>
          <div data-fantik-damage></div>
        </section>`;
        try {
          await ChatMessage.create({
            speaker: zolSpeaker(),
            content: gmContent,
            rolls: [...hitDamages],
            whisper: gmIds,
            type: 'damage',
            system: {targets: [desc]},
            flags: {
              'dice-so-nice': {skip: true},
              'fantik-automations': {spellCard: {version: 2, targets: [desc], damage: true}}
            }
          });
        } catch (err) {
          console.warn('Золтрак | GM per-target Apply card failed', err);
        }
      }
    }
  }

  zolRecoveryRolls.length = 0;
  for (const pending of zolPendingMessages.splice(0)) {
    try { await pending.delete(); } catch {}
  }
}

async function zolSend(data) {
  for (;;) {
    try {
      const payload = {...data, ...(Array.isArray(data.rolls) ? {rolls: [...data.rolls]} : {})};
      const message = await ChatMessage.create(payload);
      if (!message) throw new Error('Сервер не підтвердив створення картки.');
      return message;
    } catch (error) {
      console.error('Золтрак | Card data retained', data, error);
      const retry = await foundry.applications.api.DialogV2.wait({
        window: {title: 'Золтрак · картка'},
        content: '<p>Картку не підтверджено. Перевір чат перед повторенням. Кидки збережено в пам’яті та консолі.</p>',
        buttons: [
          {action: 'retry', label: 'Повторити надсилання', default: true, callback: () => true},
          {action: 'cancel', label: 'Завершити', callback: () => false}
        ],
        rejectClose: false
      });
      if (!retry) {
        globalThis[Symbol.for('fantik.zoltraak.unsent')] = data;
        error.zolDeliveryCancelled = true;
        throw error;
      }
    }
  }
}

// --- Scene geometry & hit testing ---

function zolTokens() {
  return zolSceneReady()
    ? canvas.tokens.placeables.filter(t => t.actor && t.isVisible && t.visible !== false)
    : [];
}

function zolUnits() {
  const units = String(globalThis.canvas?.scene?.grid?.units ?? 'ft').toLowerCase();
  return {units, metric: /^(m|м|met(?:er|re)s?|метр[иів]*)$/.test(units)};
}

function zolRangeLimit() {
  const m = ZOL_MODES[zolState.mode];
  return zolUnits().metric ? m.rangeM : m.rangeFt;
}

function zolDistance(a, b) {
  if (!a || !b || !zolSceneReady()) return null;
  try { return canvas.grid.measurePath([a.center, b.center]).distance; }
  catch { return null; }
}

function zolTargetStatus(t) {
  const distance = zolDistance(zolCasterToken, t);
  const limit = zolRangeLimit();
  const out = distance != null && distance > limit + 1e-6;
  return {allowed: !out || zolState.overrideRange, out, distance};
}

function zolHit(event) {
  if (!zolSceneReady()) return null;
  const p = canvas.canvasCoordinatesFromClient({x: event.clientX, y: event.clientY});
  return [...zolTokens()].reverse().find(t => p.x >= t.x && p.x <= t.x + t.w && p.y >= t.y && p.y <= t.y + t.h) ?? null;
}

function zolRefresh() { zolUI?.render(); }

// --- Compact Picker UI (Great Old One Warlock theme, Chromatic Orb layout discipline) ---

function zolSlotOptionsHtml() {
  const spells = zolCaster?.system?.spells ?? {};
  const opts = ['<option value="none">Без чарунки</option>'];
  for (let lvl = 1; lvl <= 9; lvl++) {
    const entry = spells[`spell${lvl}`];
    const max = Number(entry?.max);
    const val = Number(entry?.value);
    const suffix = Number.isFinite(max) && max > 0 ? ` · є ${Number.isFinite(val) ? val : 0}` : '';
    opts.push(`<option value="spell${lvl}">${lvl} р. (+${lvl})${suffix}</option>`);
  }
  if (spells.pact) {
    const plvl = Math.max(1, Math.min(9, Number(spells.pact.level) || 5));
    const pval = Number(spells.pact.value);
    const suffix = Number.isFinite(pval) ? ` · є ${pval}` : '';
    opts.push(`<option value="pact">Пакт ${plvl} р. (+${plvl})${suffix}</option>`);
  }
  return opts.join('');
}

function zolCreateUI() {
  const root = document.createElement('section');
  root.id = 'fantik-zoltraak';
  root.setAttribute('aria-label', 'Золтрак');
  const slotHtml = zolSlotOptionsHtml();
  const spOptsHtml = [
    ...zolState.spSources.map(s => `<option value="${zolEsc(s.id)}">${zolEsc(s.label)}</option>`),
    '<option value="manual">Вручну (без списання SP)</option>'
  ].join('');

  root.innerHTML = `<style>
  #fantik-zoltraak{--zol:#7de8e0;--zol-border:#67569e;--zol-soft:#223842;position:fixed;z-index:10000;left:50%;bottom:92px;transform:translateX(-50%);width:392px;max-width:calc(100vw - 24px);padding:13px;box-sizing:border-box;border:1px solid var(--zol-border);border-radius:10px;background:#141220fa;color:#ede7f8;box-shadow:0 14px 44px #06040fcc;font:12px/1.35 sans-serif;pointer-events:auto}
  #fantik-zoltraak *{box-sizing:border-box}#fantik-zoltraak [hidden]{display:none!important}
  #fantik-zoltraak button,#fantik-zoltraak select,#fantik-zoltraak input{appearance:none!important;box-shadow:none!important;font:12px/1.3 sans-serif!important;color:#ede7f8!important;background:#1f1b30!important;border:1px solid #483d6e!important;border-radius:5px!important;height:29px;min-height:29px;max-width:100%;min-width:0;padding:4px 8px!important;margin:0!important;line-height:1.3!important;width:auto}
  #fantik-zoltraak button::before,#fantik-zoltraak button::after{content:none!important}
  #fantik-zoltraak button{cursor:pointer;display:inline-flex;align-items:center;justify-content:center;gap:4px;white-space:normal}
  #fantik-zoltraak button:disabled{opacity:.45;cursor:default}
  #fantik-zoltraak button:hover:not(:disabled){border-color:var(--zol)!important}
  #fantik-zoltraak button:focus-visible,#fantik-zoltraak select:focus-visible,#fantik-zoltraak input:focus-visible{outline:2px solid var(--zol);outline-offset:2px}
  #fantik-zoltraak header{display:flex;align-items:center;gap:6px;margin-bottom:10px}
  #fantik-zoltraak [data-drag]{flex:1;cursor:grab;touch-action:none;user-select:none;min-width:0}
  #fantik-zoltraak .zol-title{font:18px/1.15 Georgia,serif;color:#f5f0ff}
  #fantik-zoltraak .zol-muted{font:10px/1.35 sans-serif;color:#a79dc4}
  #fantik-zoltraak .zol-seg{display:grid;gap:0}
  #fantik-zoltraak .zol-seg button{border-radius:0!important;font-size:11px!important}
  #fantik-zoltraak .zol-seg button:first-child{border-radius:5px 0 0 5px!important}
  #fantik-zoltraak .zol-seg button:last-child{border-radius:0 5px 5px 0!important}
  #fantik-zoltraak .zol-seg button[aria-pressed=true]{background:var(--zol)!important;color:#120f1e!important;border-color:var(--zol)!important;font-weight:700!important}
  #fantik-zoltraak .zol-modes3{grid-template-columns:1fr 1fr 1fr}
  #fantik-zoltraak .zol-row-casts{display:flex;align-items:center;gap:8px;margin-top:8px}
  #fantik-zoltraak .zol-casts{grid-template-columns:repeat(5,1fr);flex:1}
  #fantik-zoltraak .zol-boosts{display:grid;grid-template-columns:1fr 1fr;gap:8px;margin-top:8px}
  #fantik-zoltraak .zol-field{display:grid;gap:3px;min-width:0;font-size:10px;color:#b2a8cf}
  #fantik-zoltraak .zol-field select{width:100%;font-size:11px!important}
  #fantik-zoltraak .zol-slot2{margin-top:6px}
  #fantik-zoltraak .zol-switches{display:flex;align-items:center;justify-content:space-between;gap:8px;margin-top:6px}
  #fantik-zoltraak [data-toggle]{justify-content:flex-start;border:0!important;background:transparent!important;padding:3px 0!important;font-size:11px!important;height:26px;min-height:26px}
  #fantik-zoltraak [data-toggle] i{width:27px;height:15px;background:#3a3256;border-radius:9px;position:relative;display:inline-block;flex:none;margin-right:3px;transition:background .15s}
  #fantik-zoltraak [data-toggle] i:after{content:'';position:absolute;left:2px;top:2px;width:11px;height:11px;border-radius:50%;background:#c2b9dc;transition:left .15s,background .15s}
  #fantik-zoltraak [data-toggle][aria-checked=true] i{background:var(--zol-border)}
  #fantik-zoltraak [data-toggle][aria-checked=true] i:after{left:14px;background:var(--zol)}
  #fantik-zoltraak .zol-atk{margin-top:7px}
  #fantik-zoltraak [data-settings]{position:absolute;bottom:calc(100% + 8px);left:0;width:100%;max-height:55vh;overflow:auto;background:#191628;border:1px solid var(--zol-border);border-radius:9px;padding:12px;box-shadow:0 8px 28px #05030d99}
  #fantik-zoltraak [data-settings].zol-below{bottom:auto;top:calc(100% + 8px)}
  #fantik-zoltraak .zol-setting{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1.05fr);gap:8px;align-items:center;margin-bottom:8px;font-size:11px;color:#cfc7e6}
  #fantik-zoltraak .zol-setting:last-child{margin-bottom:0}
  #fantik-zoltraak .zol-setting select,#fantik-zoltraak .zol-setting input{width:100%}
  #fantik-zoltraak [data-status]{padding-top:7px;min-height:22px;font-size:11px;color:var(--zol);overflow-wrap:anywhere}
  #fantik-zoltraak .zol-footer{display:flex;flex-wrap:nowrap;gap:5px;margin-top:8px;padding-top:8px;border-top:1px solid #30284d}
  #fantik-zoltraak .zol-footer button{flex:1 1 auto;white-space:nowrap;font-size:10px!important;padding:4px 5px!important;background:transparent!important}
  #fantik-zoltraak .zol-footer button.zol-primary{background:var(--zol)!important;color:#120f1e!important;border-color:var(--zol)!important;font-weight:700!important}
  #fantik-zoltraak .zol-footer [data-undo]{flex:0 0 26px}
  #fantik-zoltraak .zol-actions{display:contents}
  </style>
  <header>
    <div data-drag>
      <div class="zol-title">Золтрак</div>
      <div class="zol-muted" data-counter></div>
    </div>
    <button type="button" data-gear aria-label="Налаштування" title="Налаштування">⚙</button>
    <button type="button" data-end aria-label="Закрити" title="Закрити · Esc">×</button>
  </header>
  <div class="zol-seg zol-modes3" role="group" aria-label="Режим Золтраку">
    <button type="button" data-zmode="zoltraak" title="Силовий · 240 ft · окремі промені">Золтрак</button>
    <button type="button" data-zmode="psychic" title="Психічний · 90 ft · крізь будь-які перешкоди">Психічний</button>
    <button type="button" data-zmode="epic" title="Аркана (force) · 240 ft · промені касту зливаються в 1 постріл">Епічний</button>
  </div>
  <div class="zol-row-casts">
    <div class="zol-seg zol-casts" role="group" aria-label="Кількість кастів">
      <button type="button" data-casts="1" title="1 каст">1</button>
      <button type="button" data-casts="2" title="2 касти">2</button>
      <button type="button" data-casts="3" title="3 касти">3</button>
      <button type="button" data-casts="4" title="4 касти">4</button>
      <button type="button" data-casts="5" title="5 кастів (мультиатака + прискорення + бонусна)">5</button>
    </div>
    <button type="button" data-toggle="addProf" role="switch" aria-checked="true" title="Додати бонус майстерності до шкоди кожного променя"><i></i><span>+БМ</span></button>
  </div>
  <div class="zol-boosts">
    <label class="zol-field">Чарунка / каст<select name="slot1">${slotHtml}</select></label>
    <label class="zol-field">Sorcery / каст<select name="spMode">
      <option value="none">Без SP</option>
      <option value="beam">1 SP (+1 промінь)</option>
      <option value="slot2">1 SP + 2-га чарунка</option>
    </select></label>
  </div>
  <label class="zol-field zol-slot2" data-slot2-wrap hidden>2-га чарунка / каст<select name="slot2">${slotHtml}</select></label>
  <div class="zol-switches">
    <button type="button" data-toggle="consume" role="switch" aria-checked="false"><i></i><span>Списати ресурси</span></button>
    <button type="button" data-toggle="range" role="switch" aria-checked="false" title="Дозволити цілі поза дальністю"><i></i><span>Ігнорувати відстань</span></button>
  </div>
  <div class="zol-seg zol-modes3 zol-atk" role="group" aria-label="Режим атаки">
    <button type="button" data-atk="dis">Завада</button>
    <button type="button" data-atk="normal">Нормальна</button>
    <button type="button" data-atk="adv">Перевага</button>
  </div>
  <div data-settings hidden>
    ${zolState.sources.length ? `<label class="zol-setting"><span>Джерело заклять</span><select name="ability">${zolState.sources.map(s => `<option value="${zolEsc(s.value)}">${zolEsc(s.label)}</option>`).join('')}</select></label>` : ''}
    <label class="zol-setting" data-manual-atk><span>Бонус атаки</span><input name="manualAttack" type="number" step="1" placeholder="+бонус"></label>
    <label class="zol-setting" data-manual-cha><span>Модифікатор Хар</span><input name="manualCha" type="number" step="1" placeholder="Хар"></label>
    <label class="zol-setting" data-manual-prof><span>Бонус майстерності</span><input name="manualProf" type="number" step="1" placeholder="БМ"></label>
    <label class="zol-setting"><span>Поріг криту (d20)</span><input name="critThreshold" type="number" min="2" max="20" step="1" value="17"></label>
    <div class="zol-setting"><span>Перевірка AC цілей</span><button type="button" data-toggle="checkAC" role="switch" aria-checked="true" title="Автоматично звіряти атаки з AC цілі (крит завжди влучає, нат. 1 промах)"><i></i><span>Увімкнено</span></button></div>
    <label class="zol-setting" data-ac-bonus><span>Модифікатор AC</span><input name="acBonus" type="number" step="1" value="0" placeholder="+0 (укриття / Щит)"></label>
    <label class="zol-setting"><span>Ручні +промені/каст</span><input name="manualExtraBeams" type="number" min="0" max="20" step="1" value="0"></label>
    <label class="zol-setting"><span>Ресурс SP</span><select name="spSourceId">${spOptsHtml}</select></label>
    <div class="zol-setting"><span>Анімації JB2A</span><button type="button" data-toggle="effects" role="switch" aria-checked="true"><i></i><span>Увімкнено</span></button></div>
  </div>
  <div data-status role="status" aria-live="polite"></div>
  <div class="zol-footer">
    <div class="zol-actions" data-actions></div>
    <button type="button" data-untargeted>Без цілі</button>
    <button type="button" data-card>Лише картка</button>
  </div>`;

  document.body.append(root);
  const field = name => root.querySelector(`[name="${name}"]`);
  if (field('ability')) field('ability').value = zolState.ability;
  field('spSourceId').value = zolState.spSourceId;

  let waiter, closed = false, drag = null;
  const signal = value => {
    if (waiter) {
      const resolve = waiter;
      waiter = null;
      resolve(value);
    }
  };
  const board = () => globalThis.canvas?.app?.view ?? globalThis.canvas?.app?.canvas ?? document.getElementById('board');
  const initialBoard = board();
  const aimClass = `fantik-zol-aim-${zolState.castId}`;
  const aimStyle = document.createElement('style');
  root.append(aimStyle);
  let cursorColor = null;

  function syncCursor(planning) {
    initialBoard?.classList.toggle(aimClass, planning && zolSceneReady());
    if (!planning) return;
    const color = zolState.hover && !zolTargetStatus(zolState.hover).allowed
      ? '#ff6b81'
      : ZOL_MODES[zolState.mode].accent;
    if (color === cursorColor) return;
    cursorColor = color;
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="32" height="32" viewBox="0 0 32 32"><g fill="none" stroke-linecap="round"><circle cx="16" cy="16" r="10" stroke="#0b0816" stroke-width="3.6"/><circle cx="16" cy="16" r="10" stroke="${color}" stroke-width="1.6"/><polygon points="16,4 28,16 16,28 4,16" stroke="#0b0816" stroke-width="2.6"/><polygon points="16,4 28,16 16,28 4,16" stroke="${color}" stroke-width="1.1" stroke-opacity=".85"/><path d="M1 16H9M23 16H31M16 1V9M16 23V31" stroke="#0b0816" stroke-width="3.4"/><path d="M1 16H9M23 16H31M16 1V9M16 23V31" stroke="${color}" stroke-width="1.5"/></g><circle cx="16" cy="16" r="1.8" fill="${color}" stroke="#0b0816" stroke-width=".7"/></svg>`;
    aimStyle.textContent = `.${aimClass}{cursor:url("data:image/svg+xml,${encodeURIComponent(svg)}") 16 16,crosshair!important;}`;
  }

  function hint(text) { root.querySelector('[data-status]').textContent = text; }

  const onPointer = event => {
    if (event.target !== board() || zolState.phase !== 'plan') return;
    if (event.button === 2) {
      const target = zolHit(event);
      if (!target) return;
      event.preventDefault();
      event.stopImmediatePropagation();
      signal({action: 'removeTarget', target});
      return;
    }
    if (event.button !== 0) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    const target = zolHit(event);
    if (!target) return;
    const status = zolTargetStatus(target);
    if (!status.allowed) {
      hint(`Поза дальністю (${zolRangeLimit()} ${zolUnits().units}). Увімкни «Ігнорувати відстань».`);
      return;
    }
    const maxShots = zolMaxShots();
    const remaining = Math.max(0, maxShots - zolState.queue.length);
    const count = event.altKey
      ? remaining
      : event.shiftKey
        ? (ZOL_MODES[zolState.mode].merged ? 1 : zolBeamsPerCast())
        : 1;
    signal({action: 'add', target, count});
  };

  const onContext = event => {
    if (event.target === board() && zolState.phase === 'plan' && zolHit(event)) {
      event.preventDefault();
      event.stopImmediatePropagation();
    }
  };

  const onMove = event => {
    if (drag) {
      root.style.left = `${Math.max(8, Math.min(innerWidth - root.offsetWidth - 8, event.clientX - drag.x))}px`;
      root.style.top = `${Math.max(8, Math.min(innerHeight - root.offsetHeight - 8, event.clientY - drag.y))}px`;
      return;
    }
    const target = event.target === board() && zolState.phase === 'plan' ? zolHit(event) : null;
    if (target !== zolState.hover) {
      zolState.hover = target;
      render();
    }
  };

  const onUp = () => { drag = null; };

  const onKey = event => {
    const inInput = /INPUT|SELECT|TEXTAREA/.test(event.target?.tagName);
    if (event.key === 'Escape' && zolState.phase !== 'rolling') {
      event.preventDefault();
      event.stopImmediatePropagation();
      signal({action: 'end'});
    } else if (event.key === 'Backspace' && !inInput && zolState.phase === 'plan') {
      event.preventDefault();
      signal({action: 'undo'});
    } else if (event.key === 'Enter' && !inInput && zolState.phase === 'plan' && zolState.queue.length) {
      event.preventDefault();
      signal({action: 'fire'});
    }
  };

  function syncConsumeDefault() {
    const check = zolCanPay();
    zolState.consume = check.hasCost && check.ok;
  }

  root.querySelector('[data-gear]').onclick = () => {
    const box = root.querySelector('[data-settings]');
    box.hidden = !box.hidden;
    if (!box.hidden) {
      const r = root.getBoundingClientRect();
      box.classList.toggle('zol-below', r.top < 250);
    }
  };
  root.querySelector('[data-end]').onclick = () => {
    if (zolState.phase === 'rolling') {
      zolRun.stop = true;
      hint('Завершення після кидка…');
    } else {
      signal({action: 'end'});
    }
  };
  root.querySelector('[data-card]').onclick = () => signal({action: 'cardOnly'});
  root.querySelector('[data-untargeted]').onclick = () => signal({action: 'untargeted'});
  root.querySelector('[data-drag]').onpointerdown = event => {
    if (event.button !== 0) return;
    event.preventDefault();
    const r = root.getBoundingClientRect();
    drag = {x: event.clientX - r.left, y: event.clientY - r.top};
    root.style.left = `${r.left}px`;
    root.style.top = `${r.top}px`;
    root.style.bottom = 'auto';
    root.style.transform = 'none';
  };

  root.querySelectorAll('[data-zmode]').forEach(b => {
    b.onclick = () => {
      if (zolState.phase === 'rolling') return;
      zolState.mode = b.dataset.zmode;
      zolState.queue = zolState.queue.slice(0, zolMaxShots());
      zolSavePrefs();
      render();
    };
  });

  root.querySelectorAll('[data-casts]').forEach(b => {
    b.onclick = () => {
      if (zolState.phase === 'rolling') return;
      zolState.casts = Number(b.dataset.casts);
      zolState.queue = zolState.queue.slice(0, zolMaxShots());
      syncConsumeDefault();
      render();
    };
  });

  root.querySelectorAll('[data-atk]').forEach(b => {
    b.onclick = () => {
      if (zolState.phase === 'rolling') return;
      zolState.attackMode = b.dataset.atk;
      render();
    };
  });

  root.querySelectorAll('[data-toggle]').forEach(b => {
    b.onclick = () => {
      if (zolState.phase === 'rolling') return;
      const key = {consume: 'consume', range: 'overrideRange', effects: 'effects', addProf: 'addProf', checkAC: 'checkAC'}[b.dataset.toggle];
      zolState[key] = !zolState[key];
      if (key === 'addProf') zolSavePrefs();
      render();
    };
  });

  root.addEventListener('change', event => {
    const name = event.target.name;
    if (name === 'slot1') {
      zolState.slot1 = field('slot1').value;
      zolState.queue = zolState.queue.slice(0, zolMaxShots());
      syncConsumeDefault();
    } else if (name === 'spMode') {
      zolState.spMode = field('spMode').value;
      if (zolState.spMode !== 'slot2') zolState.slot2 = 'none';
      zolState.queue = zolState.queue.slice(0, zolMaxShots());
      syncConsumeDefault();
    } else if (name === 'slot2') {
      zolState.slot2 = field('slot2').value;
      zolState.queue = zolState.queue.slice(0, zolMaxShots());
      syncConsumeDefault();
    } else if (name === 'ability') {
      zolState.ability = field('ability').value;
    } else if (name === 'manualAttack') {
      zolState.manualAttack = field('manualAttack').value;
    } else if (name === 'manualCha') {
      zolState.manualCha = field('manualCha').value;
    } else if (name === 'manualProf') {
      zolState.manualProf = field('manualProf').value;
    } else if (name === 'critThreshold') {
      zolState.critThreshold = field('critThreshold').value;
    } else if (name === 'acBonus') {
      zolState.acBonus = field('acBonus').value;
    } else if (name === 'manualExtraBeams') {
      zolState.manualExtraBeams = field('manualExtraBeams').value;
      zolState.queue = zolState.queue.slice(0, zolMaxShots());
    } else if (name === 'spSourceId') {
      zolState.spSourceId = field('spSourceId').value;
      syncConsumeDefault();
    }
    render();
  });

  window.addEventListener('pointerdown', onPointer, true);
  window.addEventListener('contextmenu', onContext, true);
  window.addEventListener('pointermove', onMove, true);
  window.addEventListener('pointerup', onUp, true);
  window.addEventListener('pointercancel', onUp, true);
  window.addEventListener('keydown', onKey, true);

  function render() {
    if (closed) return;
    const rolling = zolState.phase === 'rolling';
    const planning = zolState.phase === 'plan';
    const m = ZOL_MODES[zolState.mode];
    root.style.setProperty('--zol', m.accent);
    root.style.setProperty('--zol-border', m.border);
    root.style.setProperty('--zol-soft', m.accentSoft);
    syncCursor(planning);

    const bpc = zolBeamsPerCast();
    const maxShots = zolMaxShots();
    root.querySelector('.zol-title').textContent = m.label;
    root.querySelector('[data-counter]').textContent = m.merged
      ? `Епіч. ${zolState.queue.length} / ${maxShots} · по ${bpc} пр.`
      : `Промені ${zolState.queue.length} / ${maxShots} · ${zolState.casts}×${bpc}`;

    root.querySelector('[data-slot2-wrap]').hidden = zolState.spMode !== 'slot2';
    for (const b of root.querySelectorAll('[data-zmode]')) {
      b.disabled = rolling;
      b.setAttribute('aria-pressed', String(b.dataset.zmode === zolState.mode));
    }
    for (const b of root.querySelectorAll('[data-casts]')) {
      b.disabled = rolling;
      b.setAttribute('aria-pressed', String(Number(b.dataset.casts) === zolState.casts));
    }
    for (const b of root.querySelectorAll('[data-atk]')) {
      b.disabled = rolling;
      b.setAttribute('aria-pressed', String(b.dataset.atk === zolState.attackMode));
    }
    for (const name of ['slot1', 'spMode', 'slot2', 'ability', 'manualAttack', 'manualCha', 'manualProf', 'critThreshold', 'acBonus', 'manualExtraBeams', 'spSourceId']) {
      if (field(name)) field(name).disabled = rolling;
    }

    const pay = zolCanPay();
    const consumeBtn = root.querySelector('[data-toggle=consume]');
    consumeBtn.disabled = rolling || !pay.hasCost;
    consumeBtn.title = !pay.hasCost
      ? 'Безкоштовний каст (ресурси не обрано)'
      : pay.ok
        ? `Списати: ${zolResourceSummary()}`
        : `${pay.reason} — можна кастувати без списання`;

    const mods = zolDamageMods();
    const profBtn = root.querySelector('[data-toggle=addProf]');
    profBtn.title = mods
      ? `Додати бонус майстерності (+${mods.prof}) до шкоди кожного променя`
      : 'Додати бонус майстерності до шкоди кожного променя';

    for (const b of root.querySelectorAll('[data-toggle]')) {
      const key = {consume: 'consume', range: 'overrideRange', effects: 'effects', addProf: 'addProf', checkAC: 'checkAC'}[b.dataset.toggle];
      const checked = key === 'consume' ? (pay.hasCost && zolState.consume) : zolState[key];
      b.setAttribute('aria-checked', String(!!checked));
      if (key === 'effects' || key === 'checkAC') b.querySelector('span').textContent = zolState[key] ? 'Увімкнено' : 'Вимкнено';
    }
    root.querySelector('[data-ac-bonus]').hidden = !zolState.checkAC;

    const atkResolved = zolAttackData();
    root.querySelector('[data-manual-atk]').hidden = !!(atkResolved && zolCaster && zolState.sources.length && !zolState.manualAttack);
    root.querySelector('[data-manual-cha]').hidden = !!zolCaster;
    root.querySelector('[data-manual-prof]').hidden = !!zolCaster;
    if (!atkResolved && !zolState.sources.length) root.querySelector('[data-settings]').hidden = false;

    root.querySelector('[data-card]').disabled = rolling;
    root.querySelector('[data-untargeted]').disabled = rolling;

    if (rolling) {
      hint('Кидаємо кубики…');
    } else if (zolState.hover) {
      const t = zolState.hover;
      const st = zolTargetStatus(t);
      const count = zolState.queue.filter(q => q.target.id === t.id).length;
      const distText = st.distance != null ? ` · ${Math.round(st.distance * 10) / 10} ${zolUnits().units}` : '';
      const countText = count ? ` · ×${count}` : '';
      hint(`${t.name}${distText}${countText}${st.out ? ' · поза радіусом' : ''}`);
    } else if (!zolSceneReady()) {
      hint('Без сцени · доступний кидок без цілі або картка');
    } else {
      hint(m.merged
        ? 'ЛКМ +1 · Alt усе · ПКМ −1 · Enter вогонь'
        : `ЛКМ +1 · Shift +${bpc} · Alt усе · ПКМ −1`);
    }

    const actions = root.querySelector('[data-actions]');
    actions.replaceChildren();
    if (rolling) return;
    if (zolState.queue.length) {
      const fire = document.createElement('button');
      fire.type = 'button';
      fire.className = 'zol-primary';
      fire.textContent = `Випустити (${zolState.queue.length})`;
      fire.title = 'Запустити кидки · Enter';
      fire.onclick = () => signal({action: 'fire'});
      actions.append(fire);

      const undo = document.createElement('button');
      undo.type = 'button';
      undo.dataset.undo = '';
      undo.textContent = '↶';
      undo.title = 'Скасувати останній крок · Backspace';
      undo.onclick = () => signal({action: 'undo'});
      actions.append(undo);
    }
    const cancel = document.createElement('button');
    cancel.type = 'button';
    cancel.textContent = 'Скасувати';
    cancel.onclick = () => signal({action: 'end'});
    actions.append(cancel);
  }

  return {
    render,
    hint,
    signal,
    wait: () => new Promise(resolve => { waiter = resolve; }),
    destroy() {
      if (closed) return;
      closed = true;
      signal({action: 'end'});
      root.remove();
      window.removeEventListener('pointerdown', onPointer, true);
      window.removeEventListener('contextmenu', onContext, true);
      window.removeEventListener('pointermove', onMove, true);
      window.removeEventListener('pointerup', onUp, true);
      window.removeEventListener('pointercancel', onUp, true);
      window.removeEventListener('keydown', onKey, true);
      initialBoard?.classList.remove(aimClass);
    }
  };
}

// --- Scene targeting overlay + Great Old One Zoltraak Sequencer/JB2A VFX ---

function zolCreateVisual() {
  if (!zolSceneReady() || !canvas.clientCoordinatesFromCanvas) return null;
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('aria-hidden', 'true');
  svg.style.cssText = 'position:fixed;inset:0;width:100vw;height:100vh;z-index:79;pointer-events:none;overflow:hidden;';
  svg.innerHTML = `<g data-range>
    <circle data-range-shadow fill="none" stroke="#0d0a1a" stroke-opacity=".82" stroke-width="6"/>
    <circle data-range-tint fill="#7de8e0" fill-opacity=".06" stroke="#7de8e0" stroke-opacity=".9" stroke-width="2.4"/>
    <text text-anchor="middle" fill="#f3eeff" stroke="#0d0a1a" stroke-width="5" stroke-linejoin="round" paint-order="stroke" font-family="sans-serif" font-size="12" font-weight="600"></text>
  </g>
  <g data-lines></g>
  <g data-markers></g>
  <path data-hover fill="none" stroke="#ede7f8" stroke-opacity=".55" stroke-dasharray="4 6"/>`;
  document.body.append(svg);

  let frame, dead = false, aborted = false, cleanup;
  const routeName = `fantik-zol-route-${game.user.id}-${zolState.castId}`;
  const reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  const publicCast = !zolState.privacy.blind && !zolState.privacy.whisper.length;
  const sharedRays = zolCreateSharedRays(routeName, publicCast);
  const canAnimate = () => zolState.effects && !reduced
    && game.modules.get('sequencer')?.active
    && typeof Sequence !== 'undefined' && typeof Sequencer !== 'undefined';
  const available = keys => keys.find(key => {
    try { return !!Sequencer.Database.getEntry(key); } catch { return false; }
  });
  const point = t => canvas.clientCoordinatesFromCanvas(t.center ?? t);

  function draw() {
    if (dead) return;
    if (!zolSceneReady()) { void destroy(); return; }
    const planning = zolState.phase === 'plan';
    const m = ZOL_MODES[zolState.mode];
    const range = svg.querySelector('[data-range]');
    range.style.display = planning && zolCasterToken ? '' : 'none';

    if (planning && zolCasterToken) {
      const p = point(zolCasterToken);
      const limit = zolRangeLimit();
      const radiusPx = limit / Number(canvas.scene.grid.distance || 5) * Number(canvas.grid.size || 100);
      const edge = point({x: zolCasterToken.center.x + radiusPx, y: zolCasterToken.center.y});
      const r = Math.abs(edge.x - p.x);
      range.setAttribute('transform', `translate(${p.x} ${p.y})`);
      for (const c of range.querySelectorAll('circle')) c.setAttribute('r', r);
      const tint = range.querySelector('[data-range-tint]');
      tint.setAttribute('fill', m.accent);
      tint.setAttribute('stroke', m.accent);
      tint.setAttribute('stroke-dasharray', m.pierce ? '9 6' : '');
      const text = range.querySelector('text');
      text.setAttribute('y', -r - 12);
      text.textContent = `${limit} ${zolUnits().units}${m.pierce ? ' · крізь стіни' : ''}`;
    }

    const counts = new Map();
    for (const q of zolState.queue) {
      if (!counts.has(q.target.id)) counts.set(q.target.id, {token: q.target, n: 0, adv: 0, dis: 0});
      const c = counts.get(q.target.id);
      c.n++;
      if (q.mode === 'adv') c.adv++;
      if (q.mode === 'dis') c.dis++;
    }

    const lines = svg.querySelector('[data-lines]');
    const markers = svg.querySelector('[data-markers]');
    lines.replaceChildren();
    markers.replaceChildren();

    const uniqueTargets = [...counts.values()].map(c => c.token);
    sharedRays.sync(zolCasterToken, uniqueTargets, m.accent);

    for (const t of zolTokens()) {
      const info = counts.get(t.id);
      const hover = planning && t === zolState.hover;
      if (!info && !hover) continue;
      const p = point(t);
      const edge = point({x: t.x + t.w, y: t.y + t.h});
      const size = Math.max(18, Math.abs(edge.x - p.x) + 5);
      const allowed = zolTargetStatus(t).allowed;

      if (info && zolCasterToken && !sharedRays.visible) {
        const origin = point(zolCasterToken);
        const line = document.createElementNS(ns, 'line');
        line.setAttribute('x1', origin.x);
        line.setAttribute('y1', origin.y);
        line.setAttribute('x2', p.x);
        line.setAttribute('y2', p.y);
        line.setAttribute('stroke', m.accent);
        line.setAttribute('stroke-opacity', '0.55');
        line.setAttribute('stroke-width', String(Math.min(4, 1.2 + info.n * 0.25)));
        if (m.pierce) line.setAttribute('stroke-dasharray', '6 4');
        lines.append(line);
      }

      const g = document.createElementNS(ns, 'g');
      const circle = document.createElementNS(ns, 'circle');
      circle.setAttribute('cx', p.x);
      circle.setAttribute('cy', p.y);
      circle.setAttribute('r', size);
      circle.setAttribute('fill', 'none');
      circle.setAttribute('stroke', hover && !allowed ? '#ff6b81' : m.accent);
      circle.setAttribute('stroke-width', hover ? '2.2' : '1.4');
      g.append(circle);

      if (info) {
        const modeTag = info.adv === info.n ? ' ▲' : info.dis === info.n ? ' ▼' : '';
        const label = document.createElementNS(ns, 'text');
        label.setAttribute('x', p.x + size * 0.72);
        label.setAttribute('y', p.y - size * 0.72);
        label.setAttribute('fill', '#f6f1ff');
        label.setAttribute('font-size', '13');
        label.setAttribute('font-weight', '700');
        label.setAttribute('stroke', '#110d1f');
        label.setAttribute('stroke-width', '4');
        label.setAttribute('paint-order', 'stroke');
        label.textContent = `×${info.n}${modeTag}`;
        g.append(label);
      }
      markers.append(g);
    }

    const hoverPath = svg.querySelector('[data-hover]');
    if (planning && zolCasterToken && zolState.hover) {
      const a = point(zolCasterToken);
      const b = point(zolState.hover);
      hoverPath.setAttribute('stroke', zolTargetStatus(zolState.hover).allowed ? m.accent : '#ff6b81');
      hoverPath.setAttribute('d', `M${a.x} ${a.y}L${b.x} ${b.y}`);
    } else {
      hoverPath.setAttribute('d', '');
    }
    frame = requestAnimationFrame(draw);
  }

  async function fire(casterToken, rows, mode, beamsPerCast, diceSync = null) {
    if (aborted || !canAnimate() || !zolSceneReady()) return;
    const targeted = rows.filter(r => r.target);
    if (!targeted.length) return;
    const gridPx = Math.max(50, Number(canvas.grid?.size) || 100);
    const gridDist = Math.max(1, Number(canvas.scene?.grid?.distance) || 5);
    const rangePx = (zolRangeLimit() / gridDist) * gridPx;
    const sceneRect = canvas.dimensions?.sceneRect ?? null;
    const isPsychic = mode === 'psychic';
    const isEpic = mode === 'epic';

    // Authentic Frieren Zoltraak monochrome palette: incandescent white + smoky black void & crackling black wisps.
    const palette = isPsychic
      ? {core: '#ffffff', halo: '#e4d4ff', glowHex: 0xe6d6ff, dark: '#07040f', speckRim: '#efe5ff'}
      : {core: '#ffffff', halo: '#dde8ff', glowHex: 0xffffff, dark: '#05050a', speckRim: '#ffffff'};

    const safeFilter = (eff, name, opts) => {
      try { if (typeof eff.filter === 'function') eff.filter(name, opts); } catch {}
      return eff;
    };
    const safeShake = (seq, duration, strength) => {
      try {
        if (typeof seq.canvasPan === 'function') {
          seq.canvasPan().shake({duration, strength, frequency: 18, rotation: false});
        }
      } catch {}
    };

    const clampToScene = (x, y) => {
      if (!sceneRect) return true;
      const pad = gridPx * 0.6;
      return x >= sceneRect.x + pad && x <= sceneRect.x + sceneRect.width - pad
        && y >= sceneRect.y + pad && y <= sceneRect.y + sceneRect.height - pad;
    };

    // Sample points strictly inside the lens: dist(P, caster) <= R AND dist(P, target) <= R,
    // using Mitchell's Best-Candidate algorithm so every magic circle is maximally far from all others.
    const usedOrigins = [];
    const pickLensPoint = (t, {maxR = rangePx, minTargetR = gridPx * 2.2, minCasterR = gridPx * 1.6, candidates = 32} = {}) => {
      const c = casterToken.center;
      const g = t.center;
      const dist = Math.hypot(g.x - c.x, g.y - c.y);
      const R = Math.max(maxR, dist * 0.55 + gridPx * 2.5);
      const minX = Math.max(c.x - R, g.x - R, sceneRect ? sceneRect.x + gridPx * 0.6 : -Infinity);
      const maxX = Math.min(c.x + R, g.x + R, sceneRect ? sceneRect.x + sceneRect.width - gridPx * 0.6 : Infinity);
      const minY = Math.max(c.y - R, g.y - R, sceneRect ? sceneRect.y + gridPx * 0.6 : -Infinity);
      const maxY = Math.min(c.y + R, g.y + R, sceneRect ? sceneRect.y + sceneRect.height - gridPx * 0.6 : Infinity);

      let best = null, bestScore = -1;
      if (maxX > minX && maxY > minY) {
        let accepted = 0;
        for (let tries = 0; tries < candidates * 5 && accepted < candidates; tries++) {
          const x = minX + Math.random() * (maxX - minX);
          const y = minY + Math.random() * (maxY - minY);
          const dc = Math.hypot(x - c.x, y - c.y);
          const dt = Math.hypot(x - g.x, y - g.y);
          if (dc > R || dt > R || dc < minCasterR || dt < minTargetR || !clampToScene(x, y)) continue;
          accepted++;
          let dMin = Infinity;
          for (let j = 0; j < usedOrigins.length; j++) {
            const d = Math.hypot(x - usedOrigins[j].x, y - usedOrigins[j].y);
            if (d < dMin) dMin = d;
          }
          if (!usedOrigins.length) dMin = Math.min(dc, dt);
          if (dMin > bestScore) { bestScore = dMin; best = {x, y}; }
        }
      }
      if (!best) {
        const midX = (c.x + g.x) / 2, midY = (c.y + g.y) / 2;
        const a = Math.random() * Math.PI * 2;
        const safeR = Math.max(gridPx * 1.4, Math.min(R * 0.5, Math.max(0, R - dist * 0.5)));
        best = {x: midX + Math.cos(a) * safeR, y: midY + Math.sin(a) * safeR};
      }
      usedOrigins.push(best);
      return best;
    };

    // Real monochrome JB2A runic circles (small waves => only 3-4 active videos at once, full natural play!)
    const sealRunes = [
      available(['jb2a.magic_signs.circle.02.evocation.intro.blue', 'jb2a.cast_shape.circle.01.blue']),
      available(['jb2a.magic_signs.circle.02.conjuration.intro.blue', 'jb2a.cast_shape.circle.01.blue']),
      available(['jb2a.magic_signs.circle.02.abjuration.intro.blue', 'jb2a.cast_shape.circle.01.blue']),
      available(['jb2a.magic_signs.circle.02.divination.intro.blue', 'jb2a.cast_shape.circle.01.blue']),
      available(['jb2a.magic_signs.circle.02.transmutation.intro.blue', 'jb2a.cast_shape.circle.01.blue'])
    ].filter(Boolean);
    const castFlashKey = available(['jb2a.cast_generic.03.white']);

    // Grand luminous Frieren Magic Seal: real desaturated JB2A runes + glowing white/black vector octagram!
    const addFrierenSeal = (seq, pos, {radius = gridPx * 1.12, delay = 0, duration = 1750, spin = 105, above = true, z = 14, runeIdx = 0, useVideo = true} = {}) => {
      const r = radius;
      // 1. Soft blurred dark-void halo beneath the seal so white runes pop dramatically on any map
      const darkBase = seq.effect().atLocation(pos).delay(delay).duration(duration)
        .scaleIn(0.08, 420, {ease: 'easeOutCubic'}).scaleOut(0.08, 380, {ease: 'easeInCubic'})
        .fadeIn(200).fadeOut(380).zIndex(z - 1);
      if (above) darkBase.aboveLighting(); else darkBase.belowTokens();
      darkBase.shape('circle', {radius: r * 1.06, fillColor: palette.dark, fillAlpha: 0.42, lineSize: Math.max(8, r * 0.14), lineColor: palette.dark});
      safeFilter(darkBase, 'Blur', {strength: 7, quality: 2});

      // 2. Real intricate JB2A runic magic circle desaturated to radiant white-silver (never truncated!)
      const runeFile = useVideo && sealRunes.length ? sealRunes[runeIdx % sealRunes.length] : null;
      if (runeFile) {
        const jb = seq.effect().file(runeFile).atLocation(pos)
          .size(r * 2.45).playbackRate(1.65)
          .delay(delay).scaleIn(0.15, 360, {ease: 'easeOutCubic'})
          .fadeIn(180).fadeOut(420).opacity(0.88).zIndex(z);
        if (above) jb.aboveLighting(); else jb.belowTokens();
        safeFilter(jb, 'ColorMatrix', {saturate: -1, brightness: 1.55, contrast: 1.25});
      }

      // 3. Razor-sharp glowing Frieren octagram & compass geometry
      const sq1 = [[-r * 0.7, -r * 0.7], [r * 0.7, -r * 0.7], [r * 0.7, r * 0.7], [-r * 0.7, r * 0.7]];
      const sq2 = [[0, -r * 0.99], [r * 0.99, 0], [0, r * 0.99], [-r * 0.99, 0]];
      const eff = seq.effect().atLocation(pos)
        .delay(delay).duration(duration)
        .scaleIn(0.06, 400, {ease: 'easeOutBack'})
        .scaleOut(0.06, 360, {ease: 'easeInBack'})
        .rotateIn(spin, 620, {ease: 'easeOutCubic'})
        .rotateOut(-spin * 0.65, 380, {ease: 'easeInCubic'})
        .fadeIn(180).fadeOut(380).zIndex(z + 1);
      if (above) eff.aboveLighting(); else eff.belowTokens();
      eff.shape('circle', {radius: r, lineSize: Math.max(2.4, r * 0.032), lineColor: palette.core, fillColor: palette.halo, fillAlpha: 0.06});
      eff.shape('circle', {radius: r * 0.76, lineSize: Math.max(1.4, r * 0.018), lineColor: palette.halo, fillAlpha: 0});
      eff.shape('polygon', {points: sq1, lineSize: Math.max(1.7, r * 0.022), lineColor: palette.core, fillAlpha: 0});
      eff.shape('polygon', {points: sq2, lineSize: Math.max(1.7, r * 0.022), lineColor: palette.core, fillAlpha: 0});
      eff.shape('circle', {
        radius: Math.max(6, r * 0.16),
        fillColor: palette.dark, fillAlpha: 0.92,
        lineSize: Math.max(2.0, r * 0.026), lineColor: palette.core
      });
      safeFilter(eff, 'Glow', {distance: 12, outerStrength: 2.4, innerStrength: 0.4, color: palette.glowHex, quality: 0.25});
    };

    // Cubic Bezier math (2 independent control points => rich, varied anime beam trajectories!)
    const cubicPt = (p0, c1, c2, p3, t) => {
      const u = 1 - t;
      const u2 = u * u, u3 = u2 * u, t2 = t * t, t3 = t2 * t;
      return {
        x: u3 * p0.x + 3 * u2 * t * c1.x + 3 * u * t2 * c2.x + t3 * p3.x,
        y: u3 * p0.y + 3 * u2 * t * c1.y + 3 * u * t2 * c2.y + t3 * p3.y
      };
    };
    const cubicTan = (p0, c1, c2, p3, t) => {
      const u = 1 - t;
      return {
        x: 3 * u * u * (c1.x - p0.x) + 6 * u * t * (c2.x - c1.x) + 3 * t * t * (p3.x - c2.x),
        y: 3 * u * u * (c1.y - p0.y) + 6 * u * t * (c2.y - c1.y) + 3 * t * t * (p3.y - c2.y)
      };
    };
    const cubicRibbon = (p0, c1, c2, p3, tStart, tEnd, wStart, wEnd, steps = 22) => {
      const left = [], right = [];
      for (let s = 0; s <= steps; s++) {
        const frac = s / steps;
        const t = tStart + (tEnd - tStart) * frac;
        const pt = cubicPt(p0, c1, c2, p3, t);
        const tan = cubicTan(p0, c1, c2, p3, t);
        const len = Math.hypot(tan.x, tan.y) || 1;
        const nx = -tan.y / len, ny = tan.x / len;
        // Organic taper: fuller body with razor-pointed spearhead at leading edge
        const headTaper = s === steps ? 0.22 : (s === 0 ? 0.55 : 1);
        const halfW = (wStart + (wEnd - wStart) * frac) * 0.5 * headTaper;
        left.push([pt.x + nx * halfW, pt.y + ny * halfW]);
        right.push([pt.x - nx * halfW, pt.y - ny * halfW]);
      }
      return [...left, ...right.reverse()];
    };

    // 6 dramatically different cubic Bezier flight archetypes so NO two beams look alike!
    const buildCurveControls = (origin, dest, variant, sign, ampScale = 1) => {
      const dx = dest.x - origin.x, dy = dest.y - origin.y;
      const dist = Math.hypot(dx, dy) || 1;
      const fx = dx / dist, fy = dy / dist;
      const nx = -fy, ny = fx;
      const baseSpan = Math.min(gridPx * 6.5, Math.max(gridPx * 1.3, dist * 0.36)) * ampScale;
      const pt = (along, perp) => ({
        x: origin.x + fx * dist * along + nx * baseSpan * perp * sign,
        y: origin.y + fy * dist * along + ny * baseSpan * perp * sign
      });
      switch (variant % 6) {
        case 0: // Wide orbital sweep -> tight flank dive
          return [pt(0.22, 1.05), pt(0.76, 0.85)];
        case 1: // Anime reverse-angle launch! Shoots sideways/slightly back from circle then hooks hard into target
          return [pt(-0.12, 0.95), pt(0.58, 1.25)];
        case 2: // Late asymmetric crescent (starts tight, blossoms wide near target)
          return [pt(0.32, 0.18), pt(0.74, 1.18)];
        case 3: // Grand lazy S-sweep (smooth wide counter-curve, NOT a tiny snake)
          return [pt(0.26, 0.92), pt(0.74, -0.78)];
        case 4: // Piercing straight launch -> sharp late whip hook
          return [pt(0.45, 0.08), pt(0.84, 0.92)];
        default: // High sweeping long-range flank arc
          return [pt(0.18, 1.35), pt(0.68, 0.48)];
      }
    };

    // Big, slow, glowing white-with-black-crackle anime Zoltraak beam sweeping along a varied cubic Bezier!
    const addCurvedZoltraak = (seq, origin, dest, {delay = 0, thickness = 1, variant = 0, bowSign = 1, ampScale = 1, z = 20} = {}) => {
      const dist = Math.hypot(dest.x - origin.x, dest.y - origin.y) || 1;
      const [c1, c2] = buildCurveControls(origin, dest, variant, bowSign, ampScale);

      // 3x WIDER unforgettable anime Zoltraak dimensions!
      const wShadow = 104 * thickness;
      const wHalo = 68 * thickness;
      const wCore = 42 * thickness;
      const wFilament = 22 * thickness;

      // Muzzle burst right as beam erupts from the magic seal
      if (castFlashKey) {
        seq.effect().file(castFlashKey).atLocation(origin).scale(1.05 * Math.sqrt(thickness))
          .aboveLighting().opacity(0.95).delay(delay).zIndex(z + 4);
      }

      // 5 smooth overlapping progressive flight stages along the cubic Bezier (~450ms regal flight!)
      const stages = [
        {t0: 0.00, t1: 0.30, d: 0,   dur: 250, fo: 135},
        {t0: 0.12, t1: 0.50, d: 90,  dur: 260, fo: 145},
        {t0: 0.30, t1: 0.72, d: 185, dur: 270, fo: 150},
        {t0: 0.50, t1: 0.90, d: 280, dur: 270, fo: 155},
        {t0: 0.68, t1: 1.00, d: 365, dur: 300, fo: 185}
      ];
      for (const st of stages) {
        const wake = seq.effect().atLocation({x: 0, y: 0}).aboveLighting()
          .delay(delay + st.d).duration(st.dur).fadeIn(35).fadeOut(st.fo).zIndex(z);
        wake.shape('polygon', {
          points: cubicRibbon(origin, c1, c2, dest, st.t0, st.t1, wShadow * 0.52, wShadow, 12),
          fillColor: palette.dark, fillAlpha: 0.78, lineSize: 0
        });
        safeFilter(wake, 'Blur', {strength: 12, quality: 2});

        const core = seq.effect().atLocation({x: 0, y: 0}).aboveLighting()
          .delay(delay + st.d).duration(st.dur).fadeIn(30).fadeOut(st.fo).zIndex(z + 1);
        core.shape('polygon', {
          points: cubicRibbon(origin, c1, c2, dest, st.t0, st.t1, wHalo * 0.52, wHalo, 12),
          fillColor: palette.halo, fillAlpha: 0.52, lineSize: 0
        });
        core.shape('polygon', {
          points: cubicRibbon(origin, c1, c2, dest, st.t0, st.t1, wCore * 0.55, wCore * 1.1, 12),
          fillColor: palette.core, fillAlpha: 0.99, lineSize: 0
        });
        safeFilter(core, 'Glow', {distance: 20, outerStrength: 3.6, innerStrength: 0.7, color: palette.glowHex, quality: 0.25});
      }

      // Full-curve blazing incandescent Zoltraak discharge + long graceful anime afterglow!
      const fullDelay = delay + 390;
      const fullWake = seq.effect().atLocation({x: 0, y: 0}).aboveLighting()
        .delay(fullDelay).duration(820).fadeIn(55).fadeOut(560).zIndex(z);
      fullWake.shape('polygon', {
        points: cubicRibbon(origin, c1, c2, dest, 0, 1, wShadow * 1.08, wShadow * 0.9, 28),
        fillColor: palette.dark, fillAlpha: 0.82, lineSize: 0
      });
      safeFilter(fullWake, 'Blur', {strength: 13, quality: 2});

      const fullBeam = seq.effect().atLocation({x: 0, y: 0}).aboveLighting()
        .delay(fullDelay).duration(780).fadeIn(50).fadeOut(520).zIndex(z + 2);
      fullBeam.shape('polygon', {
        points: cubicRibbon(origin, c1, c2, dest, 0, 1, wHalo * 1.05, wHalo * 0.85, 28),
        fillColor: palette.halo, fillAlpha: 0.58, lineSize: 0
      });
      fullBeam.shape('polygon', {
        points: cubicRibbon(origin, c1, c2, dest, 0, 1, wCore * 1.12, wCore * 0.88, 28),
        fillColor: palette.core, fillAlpha: 0.99, lineSize: 0
      });
      fullBeam.shape('polygon', {
        points: cubicRibbon(origin, c1, c2, dest, 0, 1, wFilament * 1.05, wFilament * 0.75, 28),
        fillColor: '#ffffff', fillAlpha: 1.0, lineSize: 0
      });
      safeFilter(fullBeam, 'Glow', {distance: 22, outerStrength: 3.8, innerStrength: 0.8, color: palette.glowHex, quality: 0.25});

      // Signature Frieren BLACK CRACKLING ENERGY VEINS weaving across the colossal white torrent!
      const wispCount = 3;
      for (let w = 0; w < wispCount; w++) {
        const wispEff = seq.effect().atLocation({x: 0, y: 0}).aboveLighting()
          .delay(delay + 200 + w * 110).duration(720).fadeIn(45).fadeOut(460).zIndex(z + 3);
        const wSteps = 22;
        const left = [], right = [];
        const phase = w * 2.1 + Math.random() * 2;
        for (let s = 0; s <= wSteps; s++) {
          const t = s / wSteps;
          const pt = cubicPt(origin, c1, c2, dest, t);
          const tan = cubicTan(origin, c1, c2, dest, t);
          const len = Math.hypot(tan.x, tan.y) || 1;
          const nx = -tan.y / len, ny = tan.x / len;
          const jag = Math.sin(t * 20 + phase) * (wCore * 0.62) + ((s % 2 ? 1 : -1) * 7.5 * thickness);
          const cx = pt.x + nx * jag, cy = pt.y + ny * jag;
          const hw = (3.4 + (s % 3 === 0 ? 2.6 : 0)) * thickness;
          left.push([cx + nx * hw, cy + ny * hw]);
          right.push([cx - nx * hw, cy - ny * hw]);
        }
        wispEff.shape('polygon', {points: [...left, ...right.reverse()], fillColor: palette.dark, fillAlpha: 0.94, lineSize: 0});
      }

      // Two staggered bursts of bold jet-black shards & flecks dispersing off the 3x wide beam
      const speckTotal = Math.min(26, Math.max(14, Math.round(dist / (gridPx * 0.42))));
      for (let layer = 0; layer < 2; layer++) {
        const specks = seq.effect().atLocation({x: 0, y: 0}).aboveLighting()
          .delay(delay + 250 + layer * 170).duration(760 + layer * 200)
          .fadeIn(60).fadeOut(500).zIndex(z + 4);
        const driftScale = layer === 0 ? 1.15 : 2.15;
        for (let s = 0; s < speckTotal; s++) {
          const t = Math.max(0.03, Math.min(0.97, (s + 0.5) / speckTotal + (Math.random() - 0.5) * 0.04));
          const pt = cubicPt(origin, c1, c2, dest, t);
          const tan = cubicTan(origin, c1, c2, dest, t);
          const len = Math.hypot(tan.x, tan.y) || 1;
          const nx = -tan.y / len, ny = tan.x / len;
          const off = (Math.random() - 0.5) * wShadow * driftScale;
          const sx = pt.x + nx * off, sy = pt.y + ny * off;
          const sr = (4.8 + Math.random() * 6.8) * Math.sqrt(thickness);
          if (s % 3 !== 0) {
            specks.shape('polygon', {
              points: [[sx, sy - sr * 1.45], [sx + sr * 0.85, sy], [sx, sy + sr * 1.45], [sx - sr * 0.85, sy]],
              fillColor: palette.dark, fillAlpha: 0.96,
              lineSize: 1.3, lineColor: palette.speckRim
            });
          } else {
            specks.shape('circle', {
              radius: sr * 0.78, offset: {x: sx, y: sy},
              fillColor: palette.dark, fillAlpha: 0.95,
              lineSize: 1.1, lineColor: palette.speckRim
            });
          }
        }
      }

      // Massive luminous impact shockwave ring at the target
      const hitDelay = delay + 430;
      const ring = seq.effect().atLocation(dest).aboveLighting()
        .delay(hitDelay).duration(680)
        .scaleIn(0.14, 290, {ease: 'easeOutCubic'}).fadeIn(40).fadeOut(400).zIndex(z + 5);
      ring.shape('circle', {radius: gridPx * 1.12 * Math.sqrt(thickness), lineSize: 11 * thickness, lineColor: palette.dark, fillAlpha: 0});
      ring.shape('circle', {radius: gridPx * 1.02 * Math.sqrt(thickness), lineSize: 5.5 * thickness, lineColor: palette.core, fillColor: palette.core, fillAlpha: 0.18});
      safeFilter(ring, 'Glow', {distance: 18, outerStrength: 3.2, color: palette.glowHex, quality: 0.25});
    };

    const sleep = ms => new Promise(resolve => setTimeout(resolve, Math.max(0, ms)));
    const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
    const timing = diceSync?.timing ?? {enabled: false, estimatedMs: 0, totalBatches: 0};
    const finalWaitCeiling = Math.max(60000, ((timing.totalBatches || 2) + 2) * 15000);

    // Self-calibrating inter-wave sleep spanning BOTH Attack AND Damage 3D dice!
    // Uses live measured msPerBatch so waves 0..W-2 fill the whole roll duration,
    // and the FINAL wave (+1 round) ALWAYS fires right as Damage dice finish!
    const waitBetweenWaves = async (w, totalWaves, defaultMs, minBeatMs = 740) => {
      if (aborted || !zolSceneReady()) return;
      const isBeforeFinal = (w === totalWaves - 2);
      const remainingPreFinal = Math.max(1, (totalWaves - 1) - w);

      if (!timing.enabled || !diceSync) {
        await sleep(defaultMs);
        return;
      }

      if (isBeforeFinal) {
        await sleep(Math.min(defaultMs, minBeatMs));
        if (!diceSync.done && !aborted && zolSceneReady()) {
          await Promise.race([diceSync.waitDone, sleep(finalWaitCeiling)]);
        }
        return;
      }

      if (diceSync.done) {
        await sleep(Math.min(defaultMs, minBeatMs + 80));
        return;
      }

      const remainingMs = diceSync.remainingMs();
      const budget = clamp(remainingMs / remainingPreFinal, minBeatMs, 9500);
      await sleep(minBeatMs);
      const extra = budget - minBeatMs;
      if (extra > 40 && !diceSync.done && !aborted && zolSceneReady()) {
        await Promise.race([diceSync.waitDone, sleep(extra)]);
      }
    };

    // =========================================================================
    // MODE 3: EPIC ZOLTRAAK — Dice-Synced Cutscene Per Cast (5-Seal Convergence)
    // =========================================================================
    if (isEpic) {
      const omenKey = available(['jb2a.screen_overlay.01.bad_omen.dark_black']);
      const sphereKey = available(['jb2a.sphere_of_annihilation.200px.white']);
      const blackHoleKey = available(['jb2a.celestial_bodies.black_hole.001.8x8.outward.complete.white']);
      const arcanaBlackBeam = available(['jb2a.breath_weapons02.burst.line.arcana.dark_black.01']);
      const whiteHelixBeam = available(['jb2a.ranged_helix.001.white', 'jb2a.cast_generic.03.white']);
      const boomKey = available(['jb2a.explosion.bluewhite', 'jb2a.impact.013.001.white', 'jb2a.impact.white']);
      const crackKey = available(['jb2a.impact.ground_crack.white.01']);

      const feedCount = Math.min(6, Math.max(5, beamsPerCast));
      const epicWaveDefault = timing.enabled && targeted.length > 1
        ? clamp(timing.estimatedMs / (targeted.length - 1), 1200, 9500)
        : 1550;

      for (let i = 0; i < targeted.length; i++) {
        if (aborted || !zolSceneReady()) break;
        const t = targeted[i].target;
        const dx = t.center.x - casterToken.center.x;
        const dy = t.center.y - casterToken.center.y;
        const dist = Math.hypot(dx, dy) || 1;
        const angle = Math.atan2(dy, dx);
        const focalDist = Math.min(gridPx * 1.5, dist * 0.34);
        const focal = {
          x: casterToken.center.x + Math.cos(angle) * focalDist,
          y: casterToken.center.y + Math.sin(angle) * focalDist
        };

        // For a single Epic cast with active 3D dice, charge seals & singularity while dice roll,
        // then unleash the colossal cannon right as Damage dice settle!
        const singleSync = (targeted.length === 1 && timing.enabled && diceSync && !diceSync.done);
        const chargeSeq = new Sequence();
        const chargeHold = singleSync ? Math.min(14000, Math.max(2400, timing.estimatedMs + 1200)) : 2600;

        if (i === 0 && omenKey) {
          chargeSeq.effect().file(omenKey).screenSpace().screenSpaceScale({x: 1, y: 1, fitX: true, fitY: true})
            .opacity(0.32).duration(chargeHold).fadeIn(300).fadeOut(750);
        }

        addFrierenSeal(chargeSeq, casterToken.center, {
          radius: gridPx * 2.1, delay: 0, duration: chargeHold, spin: 85, above: false, z: 5, runeIdx: i, useVideo: true
        });

        const epicLensR = Math.min(rangePx, Math.max(gridPx * 14, dist * 1.2));
        for (let k = 0; k < feedCount; k++) {
          const sealPos = pickLensPoint(t, {maxR: epicLensR, minTargetR: gridPx * 2.6, minCasterR: gridPx * 2.3, candidates: 30});
          addFrierenSeal(chargeSeq, sealPos, {
            radius: gridPx * (1.2 + (k % 3) * 0.18),
            delay: k * 90,
            duration: singleSync ? Math.min(8000, Math.max(2000, timing.estimatedMs)) : 1750,
            spin: k % 2 === 0 ? 115 : -115,
            above: true,
            z: 15,
            runeIdx: k,
            useVideo: k < 3
          });
          addCurvedZoltraak(chargeSeq, sealPos, focal, {
            delay: 360 + k * 85,
            thickness: 0.72,
            variant: (k + i) % 6,
            bowSign: k % 2 === 0 ? 1 : -1,
            ampScale: 0.85 + (k % 3) * 0.16,
            z: 18
          });
        }

        addFrierenSeal(chargeSeq, focal, {
          radius: gridPx * 1.35, delay: 420,
          duration: singleSync ? Math.min(9000, Math.max(2200, timing.estimatedMs + 400)) : 1850,
          spin: -145, above: true, z: 20, useVideo: false
        });
        if (sphereKey) {
          chargeSeq.effect().file(sphereKey).atLocation(focal).scale(1.1).aboveLighting()
            .scaleIn(0.1, 360, {ease: 'easeOutCubic'}).delay(450)
            .duration(singleSync ? Math.min(8500, Math.max(1200, timing.estimatedMs)) : 820)
            .fadeIn(120).fadeOut(220).zIndex(21);
        }
        if (blackHoleKey) {
          chargeSeq.effect().file(blackHoleKey).atLocation(focal).scale(0.55).playbackRate(1.5).aboveLighting()
            .opacity(0.88).delay(380).fadeIn(140).fadeOut(320).zIndex(19);
        }

        let cannonSeq = chargeSeq;
        let fireDelay = 920;
        if (singleSync) {
          void chargeSeq.play({local: !publicCast});
          await sleep(260);
          if (!diceSync.done && !aborted && zolSceneReady()) {
            await Promise.race([diceSync.waitDone, sleep(finalWaitCeiling)]);
          }
          if (aborted || !zolSceneReady()) break;
          cannonSeq = new Sequence();
          fireDelay = 60;
        }

        const relayCount = dist > gridPx * 5 ? 2 : dist > gridPx * 2.5 ? 1 : 0;
        for (let rIdx = 1; rIdx <= relayCount; rIdx++) {
          const frac = rIdx / (relayCount + 1);
          const relayPos = {
            x: focal.x + (t.center.x - focal.x) * frac,
            y: focal.y + (t.center.y - focal.y) * frac
          };
          addFrierenSeal(cannonSeq, relayPos, {radius: gridPx * 1.1, delay: Math.max(0, fireDelay - 140) + rIdx * 65, duration: 1200, spin: 165, above: true, z: 18, useVideo: false});
        }

        addCurvedZoltraak(cannonSeq, focal, t.center, {
          delay: fireDelay,
          thickness: 2.0,
          variant: 4,
          bowSign: i % 2 === 0 ? 1 : -1,
          ampScale: 0.3,
          z: 23
        });
        if (arcanaBlackBeam) {
          cannonSeq.effect().file(arcanaBlackBeam).atLocation(focal).stretchTo(t).scale({x: 1, y: 2.8})
            .aboveLighting().opacity(0.92).delay(fireDelay + 140).fadeOut(340).zIndex(22);
        }
        if (whiteHelixBeam) {
          cannonSeq.effect().file(whiteHelixBeam).atLocation(focal).stretchTo(t).scale({x: 1, y: 2.5})
            .aboveLighting().opacity(0.94).delay(fireDelay + 180).fadeOut(300).zIndex(26);
        }

        const hitDelay = fireDelay + 420;
        if (boomKey) {
          const boom = cannonSeq.effect().file(boomKey).atLocation(t).scaleToObject(3.8).aboveLighting()
            .delay(hitDelay).zIndex(28);
          safeFilter(boom, 'ColorMatrix', {saturate: -1, brightness: 1.38, contrast: 1.25});
        }
        if (crackKey) {
          cannonSeq.effect().file(crackKey).atLocation(t).scaleToObject(3.2).belowTokens().opacity(0.9)
            .delay(hitDelay + 60).fadeOut(1600).zIndex(3);
        }
        safeShake(cannonSeq, 400, 12);
        const p = cannonSeq.play({local: !publicCast});
        if (i < targeted.length - 1) await waitBetweenWaves(i, targeted.length, epicWaveDefault, 1100);
        else await p;
      }
      return;
    }

    // =========================================================================
    // MODE 1 & 2: DICE-SYNCED SMALL-BATCH CUTSCENE (ATTACK+DAMAGE + 1 WAVE!)
    // =========================================================================
    const impactKey = available(['jb2a.impact.013.001.white', 'jb2a.impact.white']);
    const boomKey = available(['jb2a.explosion.bluewhite']);
    const eyesOneKey = isPsychic ? available(['jb2a.eyes.01.dark_purple.single', 'jb2a.eyes.01.purple.single']) : null;

    // Smart wave splitting so even 2–6 beams get a climactic "+1 final wave" when 3D dice are rolling!
    const shotCount = targeted.length;
    const waves = [];
    if (shotCount === 1) {
      waves.push(targeted);
    } else if (shotCount <= 3 && timing.enabled && timing.estimatedMs >= 2500) {
      for (const s of targeted) waves.push([s]);
    } else if (shotCount <= 6 && timing.enabled && timing.estimatedMs >= 2500) {
      const firstHalf = Math.ceil(shotCount / 2);
      waves.push(targeted.slice(0, firstHalf), targeted.slice(firstHalf));
    } else {
      const waveSize = shotCount <= 4 ? shotCount : (shotCount >= 32 ? 4 : 3);
      for (let i = 0; i < shotCount; i += waveSize) waves.push(targeted.slice(i, i + waveSize));
    }

    const preFinalCount = Math.max(1, waves.length - 1);
    const defaultWaveMs = timing.enabled && waves.length > 1
      ? clamp(timing.estimatedMs / preFinalCount, 740, 9500)
      : (shotCount >= 30 ? 960 : 1120);
    const grandDur = Math.max(3000, (timing.enabled ? timing.estimatedMs : waves.length * defaultWaveMs) + 2800);

    const introSeq = new Sequence();
    addFrierenSeal(introSeq, casterToken.center, {
      radius: gridPx * 2.0, delay: 0, duration: grandDur, spin: 65, above: false, z: 5, runeIdx: 0, useVideo: true
    });
    if (castFlashKey) {
      introSeq.effect().file(castFlashKey).atLocation(casterToken).scaleToObject(2.4).aboveLighting().zIndex(16);
    }
    void introSeq.play({local: !publicCast});
    await sleep(200);

    const GOLDEN = 2.399963229728653;
    let globalIdx = 0;
    let lastPlay = Promise.resolve();

    for (let w = 0; w < waves.length; w++) {
      if (aborted || !zolSceneReady()) break;
      const wave = waves[w];
      const waveSeq = new Sequence();
      const waveTargets = new Set();

      for (let j = 0; j < wave.length; j++) {
        const idx = globalIdx++;
        const t = wave[j].target;
        const origin = pickLensPoint(t, {
          maxR: rangePx,
          minTargetR: gridPx * 2.4,
          minCasterR: gridPx * 1.8,
          candidates: 32
        });

        const sealDelay = j * 145;
        const launchDelay = sealDelay + 430;

        // 1. MONUMENTAL Frieren magic seal (2.5–3.5 grid squares wide, JB2A runes + glowing octagram!)
        addFrierenSeal(waveSeq, origin, {
          radius: gridPx * (1.25 + (idx % 4) * 0.16),
          delay: sealDelay,
          duration: 1750 + (idx % 3) * 140,
          spin: idx % 2 === 0 ? 105 : -105,
          above: true,
          z: 14,
          runeIdx: idx,
          useVideo: true
        });

        // 2. 3x WIDER varied glowing cubic Bezier white-with-black-crackle Zoltraak beam!
        const jitterAngle = idx * GOLDEN;
        const jitterR = Math.min(34, (t.w ?? 100) * 0.3);
        const dest = {
          x: t.center.x + Math.cos(jitterAngle) * jitterR * ((idx % 3) / 2),
          y: t.center.y + Math.sin(jitterAngle) * jitterR * ((idx % 3) / 2)
        };
        const variant = (idx + w * 2 + Math.floor(Math.random() * 2)) % 6;
        const ampScale = 0.8 + Math.random() * 0.45;
        addCurvedZoltraak(waveSeq, origin, dest, {
          delay: launchDelay,
          thickness: 1.0 + (idx % 3) * 0.12,
          variant,
          bowSign: (idx + w) % 2 === 0 ? 1 : -1,
          ampScale,
          z: 20
        });

        // 3. Monumental monochrome impact per unique target in this wave
        if (!waveTargets.has(t.id)) {
          waveTargets.add(t.id);
          const hitAt = launchDelay + 430;
          if (impactKey) {
            waveSeq.effect().file(impactKey).atLocation(t).scaleToObject(2.45).aboveLighting()
              .delay(hitAt).zIndex(24);
          }
          if (boomKey && (w === waves.length - 1 || w % 2 === 1)) {
            const b = waveSeq.effect().file(boomKey).atLocation(t).scaleToObject(2.3).aboveLighting()
              .opacity(0.8).delay(hitAt + 40).zIndex(23);
            safeFilter(b, 'ColorMatrix', {saturate: -1, brightness: 1.35, contrast: 1.25});
          }
          if (isPsychic && eyesOneKey && w === 0) {
            waveSeq.effect().file(eyesOneKey).atLocation(t).scaleToObject(1.6).aboveLighting()
              .opacity(0.82).delay(hitAt - 40).fadeIn(120).fadeOut(360).zIndex(25);
          }
        }
      }

      if (w === waves.length - 1 && shotCount >= 5) {
        safeShake(waveSeq, 300, Math.min(9, 4 + Math.floor(shotCount / 10)));
      }

      lastPlay = waveSeq.play({local: !publicCast});
      if (w < waves.length - 1) await waitBetweenWaves(w, waves.length, defaultWaveMs, 680);
    }

    await lastPlay;
  }

  function destroy() {
    if (cleanup) return cleanup;
    dead = true;
    cancelAnimationFrame(frame);
    svg.remove();
    cleanup = Promise.allSettled([sharedRays.destroy()]);
    return cleanup;
  }

  function abort() {
    aborted = true;
    return destroy();
  }

  frame = requestAnimationFrame(draw);
  return {
    fire,
    abort,
    clear: () => Promise.allSettled([sharedRays.destroy()]),
    destroy
  };
}

function zolCreateSharedRays(name, publicCast) {
  let dead = false, signature = '', revision = 0, timer = null;
  let visible = false, cleanup = null;
  const available = () => publicCast && game.modules.get('sequencer')?.active
    && typeof Sequence !== 'undefined' && typeof Sequencer !== 'undefined';

  async function stop() {
    visible = false;
    if (typeof Sequencer !== 'undefined') {
      try {
        await Promise.race([
          Sequencer.EffectManager.endEffects({name, sceneId: zolScene}),
          new Promise(r => setTimeout(r, 1000))
        ]);
      } catch {}
    }
  }

  async function render(payload, version) {
    await stop();
    if (dead || version !== revision || !available() || !zolSceneReady() || !payload?.origin || !payload.targets.length) return;
    const sequence = new Sequence();
    // Never use .temporary() on public {x,y} effects: on non-owner clients Sequencer looks up {x:0,y:0} in TemporaryPositionsContainer -> undefined -> freezes PIXI ticker!
    const effect = sequence.effect().atLocation({x: 0, y: 0}).aboveLighting()
      .duration(120000).name(name);
    let segments = 0;
    const a = payload.origin;
    for (const b of payload.targets) {
      const dx = b.x - a.x, dy = b.y - a.y, len = Math.hypot(dx, dy);
      if (!len) continue;
      const x = -dy / len * 1.0, y = dx / len * 1.0;
      effect.shape('polygon', {
        points: [[a.x + x, a.y + y], [b.x + x, b.y + y], [b.x - x, b.y - y], [a.x - x, a.y - y]],
        fillColor: payload.color,
        fillAlpha: 0.55,
        lineSize: 0
      });
      segments++;
    }
    if (!segments) return;
    visible = true;
    try {
      Promise.resolve(sequence.play({local: false}))
        .catch(error => { visible = false; console.warn('Золтрак | Shared rays', error); });
    } catch (error) {
      visible = false;
      console.warn('Золтрак | Shared rays', error);
    }
  }

  function sync(originToken, targets, color) {
    if (dead) return;
    const payload = available() && originToken && canvas.tokens.get(originToken.id)
      ? {
          origin: {x: Math.round(originToken.center.x), y: Math.round(originToken.center.y)},
          targets: targets.filter(t => canvas.tokens.get(t.id) && t.isVisible)
            .map(t => ({x: Math.round(t.center.x), y: Math.round(t.center.y)})),
          color
        }
      : {origin: null, targets: [], color};
    const next = JSON.stringify(payload);
    if (next === signature) return;
    signature = next;
    revision++;
    clearTimeout(timer);
    const ver = revision;
    timer = setTimeout(() => {
      timer = null;
      void render(payload, ver);
    }, 120);
  }

  return {
    sync,
    get visible() { return visible; },
    destroy() {
      if (cleanup) return cleanup;
      dead = true;
      revision++;
      clearTimeout(timer);
      cleanup = stop();
      return cleanup;
    }
  };
}
