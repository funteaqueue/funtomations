// Chromatic Orb v3.5 · Foundry 14 / dnd5e 6.x
// 90 ft (27 m) initial cast, 30 ft (9 m) leap on d8 doubles; Fantik API 4 native Apply; concurrent DSN; event-driven overlay; safe non-.temporary() Sequencer VFX.
const ORB_LOCK = Symbol.for('fantik.chromaticOrb.chain');
if (globalThis[ORB_LOCK]) {
  ui.notifications.warn('Chromatic Orb уже відкрито. Заверши поточний ланцюжок.');
  return;
}
const orbRun = {stop:false};
globalThis[ORB_LOCK] = orbRun;
const orbEsc = value => String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const orbSvgUri = svg => typeof btoa === 'function' ? `data:image/svg+xml;base64,${btoa(svg)}` : `data:image/svg+xml,${encodeURIComponent(svg)}`;
const orbWithTimeout = (promise, ms) => new Promise((resolve, reject) => {
  const timer = setTimeout(() => resolve('timeout'), ms);
  Promise.resolve(promise).then(v => { clearTimeout(timer); resolve(v); }, e => { clearTimeout(timer); reject(e); });
});
// Shared stroke lifted onto <g> (~47% smaller than repeating stroke attrs on all 42 polygons).
const ORB_ART_URI = orbSvgUri('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 340 104"><defs><radialGradient id="g"><stop stop-color="#a7baff" stop-opacity=".36"/><stop offset="1" stop-color="#b4a0ff" stop-opacity="0"/></radialGradient><radialGradient id="h" cx=".3" cy=".2"><stop stop-color="#fff" stop-opacity=".5"/><stop offset=".7" stop-color="#fff" stop-opacity="0"/></radialGradient></defs><ellipse cx="170" cy="51" rx="83" ry="51" fill="url(#g)"/><g stroke="#e5f5ff" stroke-opacity=".22" stroke-width=".55"><polygon points="191.7,86 207.1,72.7 188.7,88.2" fill="#12564f"/><polygon points="207.1,72.7 211.3,49 211.4,53" fill="#2b166b"/><polygon points="132.9,29.3 128.6,49 128.7,53" fill="#27be6e"/><polygon points="148.3,16 151.3,13.8 132.9,29.3" fill="#2b48d2"/><polygon points="211.4,53 211.3,49 207.1,30.3" fill="#6e1b83"/><polygon points="148.3,16 170,8.6 151.3,13.8" fill="#7a2fd4"/><polygon points="170,93.4 163.2,89.4 148.3,88.1" fill="#417317"/><polygon points="140.2,76 132.9,71.7 148.3,88.1" fill="#62921e"/><polygon points="188.7,88.2 163.2,89.4 170,93.4" fill="#1d7117"/><polygon points="128.7,53 132.9,71.7 140.2,76" fill="#51b024"/><polygon points="191.7,13.9 188.7,19.6 207.1,30.3" fill="#bf2795"/><polygon points="170,8.6 188.7,19.6 191.7,13.9" fill="#d22bb1"/><polygon points="207.1,72.7 200.3,68.8 188.7,88.2" fill="#19677b"/><polygon points="207.1,72.7 211.4,53 200.3,68.8" fill="#1b2784"/><polygon points="148.3,88.1 163.2,89.4 140.2,76" fill="#5e981f"/><polygon points="132.9,29.3 128.7,53 140.2,33.6" fill="#38d6b5"/><polygon points="148.3,16 132.9,29.3 140.2,33.6" fill="#4494d9"/><polygon points="207.1,30.3 200.3,42.6 211.4,53" fill="#8d23ac"/><polygon points="148.3,16 163.2,20.8 170,8.6" fill="#904bda"/><polygon points="188.7,19.6 200.3,42.6 207.1,30.3" fill="#c829c9"/><polygon points="163.2,20.8 188.7,19.6 170,8.6" fill="#c148da"/><polygon points="188.7,88.2 180.1,79.2 163.2,89.4" fill="#1f9539"/><polygon points="141.1,56.4 128.7,53 140.2,76" fill="#33d42d"/><polygon points="200.3,68.8 211.4,53 200.3,42.6" fill="#4023ad"/><polygon points="188.7,88.2 200.3,68.8 180.1,79.2" fill="#209a88"/><polygon points="148.3,16 140.2,33.6 163.2,20.8" fill="#586add"/><polygon points="140.2,33.6 128.7,53 141.1,56.4" fill="#45d991"/><polygon points="163.2,89.4 159,70.8 140.2,76" fill="#42bc26"/><polygon points="163.2,89.4 180.1,79.2 159,70.8" fill="#26ba3e"/><polygon points="140.2,76 159,70.8 141.1,56.4" fill="#32d537"/><polygon points="188.7,19.6 180.1,34.7 200.3,42.6" fill="#a641d8"/><polygon points="163.2,20.8 180.1,34.7 188.7,19.6" fill="#a555dc"/><polygon points="200.3,68.8 200.3,42.6 181.9,58" fill="#2a41cb"/><polygon points="180.1,79.2 200.3,68.8 181.9,58" fill="#28a6c2"/><polygon points="140.2,33.6 159,44.6 163.2,20.8" fill="#6294df"/><polygon points="140.2,33.6 141.1,56.4 159,44.6" fill="#5addd3"/><polygon points="181.9,58 159,70.8 180.1,79.2" fill="#2ed4ab"/><polygon points="181.9,58 200.3,42.6 180.1,34.7" fill="#5242d8"/><polygon points="159,44.6 141.1,56.4 159,70.8" fill="#4edba5"/><polygon points="163.2,20.8 159,44.6 180.1,34.7" fill="#6265df"/><polygon points="159,44.6 159,70.8 181.9,58" fill="#4bdad9"/><polygon points="180.1,34.7 159,44.6 181.9,58" fill="#5682dc"/></g><circle cx="170" cy="51" r="42" fill="url(#h)"/><g fill="#c5d4ff"><circle cx="99" cy="60" r="1.2"/><circle cx="235" cy="35" r="1.5"/><circle cx="220" cy="77" r=".8"/></g></svg>');
const ORB_DIE_20_URI = orbSvgUri('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><path d="M12 1l10 6v11l-10 5-10-5V7zm0 0L6 9h12zM2 7l4 2-4 9m20-11l-4 2 4 9M6 9l6 10 6-10M2 18l10 1 10-1m-10 0v4" fill="none" stroke="#d8d4ce" stroke-width="1.1"/></svg>');
const ORB_DIE_8_URI = orbSvgUri('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><path d="M12 1l10 11-10 11L2 12zm0 0L9 12l3 11M2 12h20" fill="none" stroke="#d8d4ce" stroke-width="1.1"/></svg>');
const orbTypes = {
  acid:{label:'Кислота',color:'#b9ed72',vfx:'#c4ff42'}, cold:{label:'Холод',color:'#8bdcff',vfx:'#76d5ff'},
  fire:{label:'Вогонь',color:'#ffae77',vfx:'#ff8c35'}, lightning:{label:'Блискавка',color:'#b6a3ff',vfx:'#b292ff'},
  poison:{label:'Отрута',color:'#77e3b5',vfx:'#52ec86'}, thunder:{label:'Грім',color:'#f1a5e0',vfx:'#df9cf4'}
};
let orbUI, orbVisual, orbScene, orbOldTargets=[], orbTeardown;
let orbCaster, orbCasterToken, orbActivity, orbSpell, orbState;
let orbPreferenceSave = Promise.resolve();
const orbPendingMessages = [];
const orbRecoveryRolls = [];
try {
  const casterChoice = await orbResolveCaster();
  if (!casterChoice) return;
  ({caster:orbCaster,token:orbCasterToken} = casterChoice);
  orbScene = globalThis.canvas?.ready ? canvas.scene?.id : null;
  orbOldTargets = [...(game.user.targets ?? [])].map(t => t.id);
  orbResolveBinding();
  const sources = orbSources();
  const slots = orbCaster?.system.spells ?? {};
  orbState = {
    phase:'plan', level:1, slotKey:'spell1', type:orbRememberedType(), mode:'normal',
    ability:sources[0]?.value ?? '', sources, attackAvailable:false,
    manualBonus:'', consume:false, resources:'none', index:0, rows:[], used:new Set(),
    origin:orbCasterToken, hover:null, hoverStatus:null, flight:null, overrideRange:false, effects:true,
    castId:foundry.utils.randomID(), privacy:orbPrivacy(), last:null, committed:false,
    queue:[], message:null, cardId:foundry.utils.randomID()
  };
  orbState.attackAvailable = !!orbAttackData();
  orbState.consume = !!(orbCaster?.isOwner && (orbActivity || Number(slots.spell1?.value) > 0));
  if (orbActivity && !orbCanPay()) orbState.consume = false;
  orbUI = orbCreateUI();
  try { orbVisual = orbCreateVisual(); }
  catch (error) { console.warn('Chromatic Orb | Scene overlay unavailable', error); }
  orbTeardown = Hooks.on('canvasTearDown', () => {
    orbRun.stop = true;
    void orbVisual?.destroy();
    orbUI?.signal({action:'end'});
  });
  orbRefresh();
  while (!orbRun.stop) {
    let choice = await orbUI.wait();
    if (!choice || choice.action === 'end') break;
    if (choice.action === 'undo') { orbState.queue.pop(); orbState.hover=null; orbState.hoverStatus=null; orbRefresh(); continue; }
    if (choice.action === 'add') {
      if (!orbTargetStatus(choice.target).allowed) continue;
      orbState.queue.push({target:choice.target,mode:orbState.mode}); orbState.hover=null; orbState.hoverStatus=null; orbRefresh();
      if (orbState.queue.length < orbState.level + 1) continue;
      choice = {action:'start'};
    }
    if (choice.action === 'start' || choice.action === 'leap') {
      const next = orbState.queue[orbState.index];
      if (!next) { orbUI.hint('Чергу завершено.'); continue; }
      const live = orbSceneReady() && canvas.tokens.get(next.target.id);
      if (!live?.actor || !live.isVisible) { orbUI.hint('Наступна ціль недоступна. Заверши ланцюжок або використай «Без цілі».'); continue; }
      orbState.mode = next.mode;
      choice = {action:'cast', target:live};
    }
    if (choice.action !== 'cast') continue;
    if (choice.cardOnly && orbState.committed) continue;
    let target = choice.target ?? null;
    if (target && !orbTargetStatus(target,{committing:true}).allowed) { orbUI.hint('Ціль змінила відстань. Доступний перемикач «Ігнорувати відстань».'); continue; }
    const attackData = orbAttackData();
    if (!attackData && !choice.cardOnly) {
      orbUI.hint('Вкажи джерело заклять або ручний бонус у ⚙.');
      continue;
    }
    orbState.phase = 'rolling'; orbRefresh();
    if (!orbState.committed) {
      if (!await orbConsume()) break;
      orbState.committed = true;
    }
    // A scene change during consumption must not discard a paid cast.
    if (orbRun.stop || !orbSceneReady()) target = null;
    if (!target) { orbState.queue.length = orbState.index; orbState.hover = null; orbState.hoverStatus = null; orbState.origin = null; await orbVisual?.clear(); }
    if (target) {
      orbState.used.add(orbIdentity(target));
      orbSetTargets([target.id]);
      await orbVisual?.fly(orbState.origin, target);
      orbState.origin = target;
      orbState.hover = null; orbState.hoverStatus = null;
    }
    orbState.index++;
    if (choice.cardOnly) {
      await orbPublish({target:null, cardOnly:true});
      break;
    }
    // Every evaluated die is retained; damage remains a separate typed Roll.
    const Damage = CONFIG.Dice?.DamageRoll ?? Roll;
    const evalDamage = crit => new Damage(`${(orbState.level+2)*(Damage===Roll && crit?2:1)}d8`, {}, {
      type:orbState.type, properties:['mgc'], isCritical:crit,
      critical:{multiplyNumeric:orbSetting('dnd5e','criticalDamageModifiers',false),
        powerfulCritical:orbSetting('dnd5e','criticalDamageMaxDice',false),
        bonusDamage:orbActivity?.damage?.critical?.bonus ?? ''}
    }).evaluate();
    let attack = await orbEvaluateAttack(attackData);
    orbRecoveryRolls.push(attack);
    let natural, critical, damage;
    if (orbIsInteractiveDSN(attack)) {
      // Interactive throws can alter the d20 face, so resolve attack before building critical damage.
      [attack] = await orbResolveDiceBatch([attack], ['Атака']);
      orbRecoveryRolls[orbRecoveryRolls.length - 1] = attack;
      natural = orbNatural(attack);
      critical = attack.isCritical ?? (natural >= attackData.critical);
      damage = await evalDamage(critical);
      orbRecoveryRolls.push(damage);
      [damage] = await orbResolveDiceBatch([damage], ['Шкода']);
      orbRecoveryRolls[orbRecoveryRolls.length - 1] = damage;
    } else {
      natural = orbNatural(attack);
      critical = attack.isCritical ?? (natural >= attackData.critical);
      damage = await evalDamage(critical);
      orbRecoveryRolls.push(damage);
      [attack, damage] = await orbResolveDiceBatch([attack, damage], ['Атака', 'Шкода']);
    }
    const values = damage.dice.filter(d => d.faces === 8).flatMap(d => d.results)
      .filter(orbRetained).map(r => r.result);
    const doubles = [...new Set(values.filter((v,i) => values.indexOf(v) !== i))];
    const row = {id:foundry.utils.randomID(), target, attack, damage, natural, critical, doubles};
    await orbPublish(row);
    orbRecoveryRolls.length = 0;
    orbState.rows.push(row); orbState.last = row; orbState.origin = target;
    // A missing double is advisory: allow a manual leap after a damage reroll.
    // Keep the existing natural-1 stop and do not reveal hidden roll results.
    if (!target || orbRun.stop || !orbSceneReady() || orbState.index >= orbState.queue.length
      || (orbMaySee() && natural === 1)) break;
    orbState.mode = orbState.queue[orbState.index]?.mode ?? orbState.mode;
    orbState.phase = 'decision'; orbRefresh();
  }
} catch (error) {
  console.error('Chromatic Orb', error);
  ui.notifications.error(`Chromatic Orb: ${error.message ?? error}`);
  if (orbRecoveryRolls.length && !error.orbDeliveryCancelled) {
    try { await orbSend(() => ({speaker:orbSpeaker(), rolls:[...orbRecoveryRolls], ...orbState.privacy,
      content:'<p>Chromatic Orb · збережені кидки</p>', flags:{'dice-so-nice':{skip:true}}})); }
    catch (saveError) { console.error('Chromatic Orb | Unpublished rolls', orbRecoveryRolls, saveError); }
  }
} finally {
  // Always release ORB_LOCK independently of async cleanup so a stalled VFX or flag write can never lock the macro.
  try {
    try { orbUI?.destroy(); } catch (error) { console.warn(error); }
    try { await orbWithTimeout(orbVisual?.destroy(), 1200); } catch (error) { console.warn(error); }
    try { if (orbTeardown != null) Hooks.off('canvasTearDown', orbTeardown); } catch {}
    try { if (orbSceneReady()) orbSetTargets(orbOldTargets.filter(id => canvas.tokens.get(id))); } catch {}
    for (const pending of orbPendingMessages.splice(0)) { try { await orbWithTimeout(pending.delete(), 1500); } catch {} }
    try { await orbWithTimeout(orbPreferenceSave, 1500); } catch {}
  } finally {
    if (globalThis[ORB_LOCK] === orbRun) delete globalThis[ORB_LOCK];
  }
}

function orbRememberedType() {
  try {
    const type = game.user.getFlag?.('world','fantikChromaticOrbType');
    return Object.hasOwn(orbTypes, type) ? type : 'lightning';
  } catch { return 'lightning'; }
}
function orbRememberType(type) {
  if (!Object.hasOwn(orbTypes, type)) return;
  orbPreferenceSave = orbPreferenceSave.then(() => game.user.setFlag('world','fantikChromaticOrbType', type))
    .catch(error => {
      console.warn('Chromatic Orb | Could not save element preference', error);
      ui.notifications.warn('Не вдалося запам’ятати стихію. Поточний вибір залишається доступним.');
    });
}
function orbSetting(namespace,key,fallback) { try { return game.settings.get(namespace,key) ?? fallback; } catch { return fallback; } }
function orbSceneReady() { return !!(orbScene && globalThis.canvas?.ready && canvas.scene?.id === orbScene); }
function orbSetTargets(ids) { if (orbSceneReady()) { try { canvas.tokens.setTargets(ids,{mode:'replace'}); } catch (e) { console.warn('Chromatic Orb | Targets',e); } } }
function orbRetained(r) { return r.active !== false && !r.discarded; }
function orbNatural(roll) { return roll.dice.find(d=>d.faces===20)?.results.find(orbRetained)?.result; }
function orbIdentity(t) { return t.document?.uuid ?? t.id; }
function orbPrivacy() {
  const data={}; ChatMessage.applyMode(data);
  return {whisper:data.whisper ?? [],blind:!!data.blind};
}
function orbMaySee() { return !orbState.privacy.blind || orbState.privacy.whisper.some(u=>(u.id??u)===game.user.id); }
function orbSpeaker() {
  return ChatMessage.getSpeaker(orbCaster ? {actor:orbCaster,...(orbCasterToken ? {
    token:orbCasterToken.document,scene:orbCasterToken.document.parent}: {})} : {alias:game.user.name});
}
async function orbResolveCaster() {
  const controlled=(globalThis.canvas?.tokens?.controlled ?? []).filter(t=>t.actor);
  if (controlled.length === 1) return {caster:controlled[0].actor,token:controlled[0]};
  if (controlled.length > 1) {
    const selected=await foundry.applications.api.DialogV2.wait({window:{title:'Chromatic Orb · заклинач'},
      content:`<select name="caster">${controlled.map((t,i)=>`<option value="${i}">${orbEsc(t.name)}</option>`).join('')}<option value="manual">Без персонажа</option></select>`,
      buttons:[{action:'choose',label:'Обрати',default:true,callback:(_e,b)=>b.form.elements.caster.value},
        {action:'cancel',label:'Скасувати',callback:()=>null}],rejectClose:false});
    if (selected == null) return null;
    const t=controlled[Number(selected)];
    return selected==='manual' ? {caster:null,token:null} : {caster:t.actor,token:t};
  }
  const caster=game.user.character ?? null;
  const tokens=(globalThis.canvas?.tokens?.placeables ?? []).filter(t=>t.actor===caster && t.isVisible);
  return {caster,token:tokens.length===1 ? tokens[0] : null};
}
function orbResolveBinding() {
  if (!orbCaster) return;
  const supplied=typeof item !== 'undefined' ? item : (typeof scope !== 'undefined' ? scope?.item : null);
  const suppliedActivity=typeof activity !== 'undefined' ? activity : (typeof scope !== 'undefined' ? scope?.activity : null);
  const matches=Array.from(orbCaster.items ?? []).filter(i=>i.system?.identifier==='chromatic-orb'
    || /^(chromatic orb|хроматична (?:сфера|куля))$/i.test(i.name));
  orbSpell=supplied?.actor?.uuid===orbCaster.uuid ? supplied : matches.length===1 ? matches[0] : null;
  const activities=Array.from(orbSpell?.system.activities?.values?.() ?? []);
  const attacks=activities.filter(a=>a.type==='attack');
  orbActivity=suppliedActivity?.item?.uuid===orbSpell?.uuid && suppliedActivity?.actor?.uuid===orbCaster.uuid
    ? suppliedActivity : attacks.length===1 ? attacks[0] : null;
}
function orbSources() {
  if (!orbCaster) return [];
  const explicit=orbActivity?.attack?.ability || orbSpell?.system.ability;
  const keys=new Set();
  if (explicit && orbCaster.system.abilities?.[explicit]) keys.add(explicit);
  else {
    const configured=orbCaster.system.attributes?.spellcasting;
    if (configured) keys.add(configured);
    for (const cls of Object.values(orbCaster.spellcastingClasses ?? {})) {
      const key=cls.spellcasting?.ability ?? cls.system?.spellcasting?.ability;
      if (key) keys.add(key);
    }
  }
  const labels={int:'Інтелект',wis:'Мудрість',cha:'Харизма',str:'Сила',dex:'Спритність',con:'Статура'};
  return [...keys].filter(k=>orbCaster.system.abilities?.[k]).map(value=>({value,label:labels[value]??value}));
}
function orbAttackData() {
  try {
    if (!orbCaster || !orbState.sources.length) {
      if (String(orbState.manualBonus).trim()==='') return null;
      const bonus=Number(orbState.manualBonus);
      return Number.isSafeInteger(bonus) ? {parts:[String(bonus)],data:{},options:{},critical:20} : null;
    }
    const ability=orbState.ability;
    if (!ability) return null;
    let data=orbCaster.getRollData();
    data={...data,mod:orbCaster.system.abilities[ability].mod,
      roll:{type:'attack',ability,actionType:'rsak'}};
    const fields=game.dnd5e?.dataModels?.shared?.D20RollModificationField;
    if (!fields?.combineFields) throw new Error('Немає API бонусів атаки');
    const options=fields.combineFields(orbCaster.system,[`abilities.${ability}.attack.roll`,'rolls.attack','rolls.attack.rsak'],
      {rules:{category:'attack',actor:orbCaster,item:orbSpell ?? undefined,rollData:data}});
    let parts;
    if (orbActivity?.getAttackData) ({parts,data}=orbActivity.getAttackData({ability}));
    else {
      const prof=orbCaster.system.attributes.prof;
      const proficiency=typeof prof==='object' ? prof.term : prof;
      if (proficiency == null || !Number.isFinite(Number(data.mod))) throw new Error('Невідомий бонус');
      parts=[String(data.mod),String(proficiency),options.bonus].filter(p=>p!=null && p!=='');
      orbCaster.addConditionRollReduction?.(parts,data);
    }
    const critical=Number(orbActivity?.criticalThreshold ?? orbCaster.flags?.dnd5e?.spellCriticalThreshold ?? 20);
    return {parts,data,options,critical:Number.isFinite(critical)?critical:20};
  } catch (error) {
    console.warn('Chromatic Orb | Automatic attack unavailable',error);
    const bonus=String(orbState.manualBonus).trim();
    return bonus!=='' && Number.isSafeInteger(Number(bonus)) ? {parts:[bonus],data:{},options:{},critical:20} : null;
  }
}
async function orbEvaluateAttack(info) {
  let {advantage,disadvantage}=info.options;
  // Preserve active-effect advantage/disadvantage in normal mode; explicit adv/dis buttons apply on top.
  if (orbState.mode==='adv') advantage=true;
  else if (orbState.mode==='dis') disadvantage=true;
  const options={...info.options,advantage:!!advantage,disadvantage:!!disadvantage,criticalSuccess:info.critical,
    criticalFailure:1,elvenAccuracy:!!orbCaster?.getFlag?.('dnd5e','elvenAccuracy') && ['dex','int','wis','cha'].includes(orbState.ability)};
  const Class=CONFIG.Dice?.D20Roll;
  const formula=['1d20',...info.parts].join(' + ');
  if (Class) return new Class(formula,info.data,options).evaluate();
  const die=advantage && !disadvantage ? '2d20kh1' : disadvantage && !advantage ? '2d20kl1' : '1d20';
  return new Roll([die,...info.parts].join(' + '),info.data).evaluate();
}

function orbCanPay() {
  if (!orbCaster?.isOwner) return false;
  if (!orbActivity) return Number(orbCaster.system.spells?.[orbState.slotKey]?.value)>0;
  if (orbActivity.consumption?.spellSlot && orbActivity.requiresSpellSlot
    && !(Number(orbCaster.system.spells?.[orbState.slotKey]?.value)>0)) return false;
  for (const target of orbActivity.consumption?.targets ?? []) {
    if (target.type==='itemUses' && !target.target && Number(orbSpell.system.uses?.value)===0) return false;
  }
  return true;
}
async function orbConsume() {
  if (!orbState.consume) { orbState.resources='none'; return true; }
  let attempted=false;
  try {
    if (!orbCaster?.isOwner) throw new Error('Немає доступу до ресурсів персонажа.');
    if (orbActivity?.consume && orbActivity?._prepareUsageConfig) {
      const usage=orbActivity._prepareUsageConfig({create:false,concentration:false,
        spell:{slot:orbState.slotKey},scaling:Math.max(0,orbState.level-Number(orbSpell.system.level ?? 1))});
      if (!usage.hasConsumption) { orbState.resources='none'; return true; }
      attempted=true;
      const result=await orbActivity.consume(usage,{create:false,data:{}});
      if (result===false) throw new Error('Система не підтвердила списання. Перевір ресурси вручну.');
    } else {
      const entry=orbCaster.system.spells?.[orbState.slotKey];
      const available=Number(entry?.value);
      if (!Number.isFinite(available) || available<1) throw new Error('Немає доступної чарунки цього рівня.');
      attempted=true;
      const updated=await orbCaster.update({[`system.spells.${orbState.slotKey}.value`]:available-1});
      if (!updated) throw new Error('Списання не підтверджено. Перевір ресурси вручну.');
    }
    orbState.resources='spent'; return true;
  } catch (error) {
    orbState.resources=attempted?'uncertain':'none';
    const keep=await foundry.applications.api.DialogV2.wait({window:{title:'Chromatic Orb · ресурси'},
      content:`<p>${orbEsc(error.message)}</p>`,buttons:[
        {action:'continue',label:'Кастувати без списання',default:true,callback:()=>true},
        {action:'cancel',label:'Скасувати',callback:()=>false}],rejectClose:false});
    orbState.consume=false;
    return !!keep;
  }
}

function orbIsInteractiveDSN(roll) {
  const dsn=game.modules.get('dice-so-nice');
  if (!dsn?.active || !game.dice3d?.pendingThrows?.shouldStampInteractive) return false;
  const privacy=orbState.privacy;
  const publicRoll=!privacy.blind && !privacy.whisper.length;
  if (!publicRoll) return false;
  try {
    const probe=new ChatMessage({speaker:orbSpeaker(),rolls:[roll],...privacy});
    return !!game.dice3d.pendingThrows.shouldStampInteractive(probe);
  } catch { return false; }
}

async function orbResolveDiceBatch(rolls,labels=[]) {
  const dsn=game.modules.get('dice-so-nice');
  if (!dsn?.active || !game.dice3d?.showForRoll || !rolls.length) return rolls;
  const privacy=orbState.privacy;
  const publicRoll=!privacy.blind && !privacy.whisper.length;
  const viewers=publicRoll?null:[...new Set([...privacy.whisper.map(u=>u.id??u),...(!privacy.blind?[game.user.id]:[])])];
  if (!publicRoll && !viewers.length) return rolls;

  if (publicRoll && orbIsInteractiveDSN(rolls[0])) {
    const out=[];
    for (let i=0;i<rolls.length;i++) out.push(await orbResolveInteractiveDie(rolls[i],labels[i]??'Кидок'));
    return out;
  }

  // Standard 3D dice: roll attack + damage together concurrently with bounded timeout (no sequential timeBeforeHide stall).
  const batches=[];
  for (const r of rolls) batches.push(...orbDiceBatches(r));
  try {
    const jobs=batches.map(batch=>game.dice3d.showForRoll(batch,game.user,true,viewers,!orbMaySee(),null,orbSpeaker()));
    await orbWithTimeout(Promise.allSettled(jobs),10000);
  } catch (error) {
    console.warn('Chromatic Orb | Dice So Nice',error);
    ui.notifications.warn('3D-кубики недоступні; кидок збережено.');
  }
  return rolls;
}

async function orbResolveInteractiveDie(roll,label) {
  const pending=game.dice3d.pendingThrows, privacy=orbState.privacy;
  const id=foundry.utils.randomID();
  let complete, deleted;
  const wait=new Promise(resolve=>{complete=resolve;});
  const hook=Hooks.on('diceSoNiceRollComplete',messageId=>{if(messageId===id)complete();});
  const removed=Hooks.on('deleteChatMessage',message=>{if(message.id===id){deleted=true;complete();}});
  const teardown=Hooks.on('canvasTearDown',complete);
  try {
    const message=await ChatMessage.create({_id:id,speaker:orbSpeaker(),rolls:[roll],...privacy,
      content:`<p>Chromatic Orb · ${orbEsc(label)}</p>`},{keepId:true});
    if (!message) throw new Error('Не вдалося створити інтерактивний кидок.');
    orbPendingMessages.push(message);
    if (message.getFlag('dice-so-nice','interactiveThrow')?.state==='pending' || pending.isPending(id)) {
      const res=await orbWithTimeout(wait,45000);
      if (res==='timeout') ui.notifications.warn('Очікування інтерактивного кидка перевищило час; продовжуємо з поточним результатом.');
    } else {
      await orbWaitQueue(6000);
    }
    if (deleted) { const err=new Error('Кидок видалено. Ланцюжок завершено.'); err.orbDeliveryCancelled=true; throw err; }
    const finalRoll=game.messages.get(id)?.rolls[0] ?? message.rolls[0] ?? roll;
    const buckets=game.dice3d.pipeline?._buildRollList?.([finalRoll]) ?? [finalRoll];
    for (const bucket of buckets) {
      const cap=orbDiceCap();
      if (bucket.dice.reduce((n,d)=>n+d.results.length,0)>cap) {
        const extra=orbDiceBatches(bucket,cap);
        await orbWithTimeout(Promise.allSettled(extra.map(b=>game.dice3d.showForRoll(b,game.user,true,null,false,null,orbSpeaker()))),10000);
      }
    }
    return finalRoll;
  } finally { Hooks.off('diceSoNiceRollComplete',hook); Hooks.off('deleteChatMessage',removed); Hooks.off('canvasTearDown',teardown); }
}

function orbDiceCap() {
  const value=Number(orbSetting('dice-so-nice','maxDiceNumber',100));
  return Number.isFinite(value) && value>1 ? Math.floor(value)-1 : 99;
}
function orbDiceBatches(roll,skip=0) {
  const cap=orbDiceCap(),count=roll.dice.reduce((n,d)=>n+d.results.length,0);
  if (!skip && count<=cap) return [roll];
  if (!Roll.fromTerms || !foundry.dice?.terms?.RollTerm?.fromData) return [roll];
  const batches=[];let offset=0;
  for (const die of roll.dice) {
    const start=Math.max(0,skip-offset);offset+=die.results.length;
    for (let i=start;i<die.results.length;i+=cap) {
      const results=die.results.slice(i,i+cap).map(r=>({...r,hidden:false}));
      const data={...die.toJSON(),number:results.length,results,evaluated:true};
      const term=foundry.dice.terms.RollTerm.fromData(data);
      batches.push(Roll.fromTerms([term],{...roll.options}));
    }
  }
  return batches;
}
async function orbWaitQueue(maxMs=6000) {
  const queue=game.dice3d?.queue;
  if (!queue?.idle || !queue.nextAnimation) return;
  const deadline=Date.now()+maxMs;
  while ((queue.nextAnimation._items?.length || queue.nextAnimation._isProcessing || queue.hiddenAnimationQueue?.length) && Date.now()<deadline && !orbRun.stop) {
    await new Promise(resolve=>setTimeout(resolve,32));
  }
  try { await orbWithTimeout(queue.idle(),Math.max(500,deadline-Date.now())); } catch {}
}

function orbDieIcon(faces) {
  return `<img alt="d${faces}" src="${faces===20?ORB_DIE_20_URI:ORB_DIE_8_URI}" width="23" height="23" style="border:0;vertical-align:middle">`;
}
function orbTooltip(roll) {
  const dice=[...roll.dice],formula=String(roll.formula),parts=[];
  let cursor=0;
  const values=die=>die.results.map(r=>orbRetained(r)?orbEsc(r.result):`<s style="opacity:.6">${orbEsc(r.result)}</s>`).join(' | ');
  for(const match of formula.matchAll(/\b\d*d(\d+)(?:[a-z]+(?:[<>=]+\d+|\d+)?)*/gi)){
    const index=dice.findIndex(d=>d.faces===Number(match[1]));
    if(index<0)continue;
    const die=dice.splice(index,1)[0];
    const label=die.faces===20&&/k[hl]1\b/i.test(match[0])?'1d20':match[0];
    parts.push(orbEsc(formula.slice(cursor,match.index)),`${orbEsc(label)}(${values(die)})`);
    cursor=match.index+match[0].length;
  }
  parts.push(orbEsc(formula.slice(cursor)),` = <b>${orbEsc(roll.total)}</b>`);
  for(const die of dice)parts.push(`<br>${orbEsc(die.expression??`d${die.faces}`)}(${values(die)})`);
  return `<span style="overflow-wrap:anywhere">${parts.join('')}</span>`;
}
function orbAnchor(roll,color='#f4efff',faces=null) {
  const anchor=roll.toAnchor({classes:['inline-dsn-hidden'],dataset:{tooltipHtml:orbTooltip(roll)},attrs:{style:`display:inline-flex;align-items:center;gap:6px;color:${color};background:none;border:0;padding:0;font-weight:700`}});
  if(faces)anchor.innerHTML=`${orbDieIcon(faces)}<span>${orbEsc(roll.total)}</span>`;
  return anchor.outerHTML;
}
function orbArt() {
  return `<img alt="Хроматична полігональна сфера" src="${ORB_ART_URI}" style="display:block;width:100%;height:82px;object-fit:contain;border:0">`;
}
function orbCard(row) {
  const rows=row.cardOnly?orbState.rows:[...orbState.rows,row];
  const {color,label}=orbTypes[orbState.type];
  return `<section class="fantik-spell-card" style="box-sizing:border-box;overflow:hidden;background:#202326;color:#f4efe5;border:1px solid #81745d;border-radius:9px;padding:12px;font:12px/1.45 sans-serif"><div style="display:flex;justify-content:space-between;gap:6px;color:#c6b48d;font-size:9px;letter-spacing:1.2px"><span>CHROMATIC ORB</span><span>${orbState.level} РІВЕНЬ</span></div>${orbArt()}<div style="font:20px/1.2 Georgia,serif;text-align:center;margin:0 0 9px">Хроматична сфера</div><div style="color:${color};font-size:10px;text-align:center;margin-bottom:10px">${label} · ${rows.length} / ${orbState.level+1}</div>${rows.length?rows.map((r,i)=>`<div style="border-top:1px solid #575348;padding-top:10px;margin-top:10px"><div style="display:flex;gap:7px;align-items:baseline"><span style="color:#c6b48d;font-size:10px">${String(i+1).padStart(2,'0')}</span><b style="font:15px/1.3 Georgia,serif;overflow-wrap:anywhere">${orbEsc(r.target?.name??'Без цілі')}</b></div><div data-orb-totals style="display:flex;align-items:center;gap:22px;margin-top:7px;font-size:25px;line-height:1.2">${orbAnchor(r.attack,r.natural===1?'#ee9b96':r.critical?'#a6dfc4':'#f4efe5',20)}${orbAnchor(r.damage,color,8)}</div><div style="font-size:10px;color:#c6b48d;margin-top:5px">${r.critical?'Крит · ':''}${r.doubles.length?`Дубль: ${r.doubles.join(', ')}`:'Без дубля'}</div></div>`).join(''):'<div style="text-align:center;color:#b9b5ac">Без цілі</div>'}<div data-fantik-damage style="margin-top:10px"></div></section>`;
}
async function orbPublish(row) {
  const rows=row.cardOnly?orbState.rows:[...orbState.rows,row];
  const allRolls=rows.flatMap(r=>[r.attack,r.damage]);
  const native=game.modules.get('fantik-automations')?.active
    && Number(game.modules.get('fantik-automations').api?.spellCards?.version)>=4;
  const target=row.target?{token:row.target.document.uuid,actor:row.target.actor.uuid,
    name:row.target.name,img:row.target.document.texture?.src??''}:null;
  const targets=target?[target]:[];
  // Only stamp Fantik spellCard when targets are recorded — otherwise spell-cards.js strips dnd5e's untargeted Apply tray.
  const useFantikCard=native && targets.length>0;
  const rolls=row.damage?[row.damage]:(useFantikCard?[]:allRolls);
  // Keep compact history (<= 2 KB even at 10-step level-9 Cyrillic casts); full evaluated dice live in roll.toAnchor().
  const history=rows.map(r=>({id:r.id,t:r.target?r.target.document.uuid:null,n:r.target?.name??null,
    a:r.attack.total,d:r.damage.total,nat:r.natural,c:r.critical?1:0,dbl:r.doubles}));
  const content=orbCard(row);
  const worldFlag={version:4,castId:orbState.castId,level:orbState.level,damageType:orbState.type,
    resources:orbState.resources,actor:orbCaster?.uuid??null,history,active:row.damage?row.id:null};
  const msgType=row.damage?'damage':undefined;
  const existing=orbState.message;
  const canUpdate=!!existing && (!msgType || existing.type===msgType);
  const nextId=existing ? foundry.utils.randomID() : orbState.cardId;
  const hadFantikCard=!!existing?.flags?.['fantik-automations']?.spellCard;
  // Factory rebuilds fresh cloned rolls on every retry so Foundry 14 in-place rolls mutation cannot break retries.
  const buildData=()=>canUpdate
    ?{content,rolls:[...rolls],...(msgType?{'system.targets':targets}:{}),
      'flags.dice-so-nice.skip':true,
      ...(useFantikCard?{'flags.fantik-automations.spellCard':{version:2,targets,damage:!!row.damage}}:(hadFantikCard?{'flags.fantik-automations.-=spellCard':null}:{})),
      'flags.world.fantikChromaticOrb':worldFlag}
    :{_id:nextId,speaker:orbSpeaker(),content,rolls:[...rolls],...orbState.privacy,
      ...(msgType?{type:msgType,system:{targets}}:{}),
      flags:{'dice-so-nice':{skip:true},...(useFantikCard?{'fantik-automations':{spellCard:{version:2,targets,damage:!!row.damage}}}:{}),
        world:{fantikChromaticOrb:worldFlag}}};
  const msg=await orbSend(buildData,canUpdate?existing:null);
  if (!canUpdate) orbState.message=msg;
  orbRecoveryRolls.length=0;
  for (const pending of orbPendingMessages.splice(0)) { try { await orbWithTimeout(pending.delete(),1500); } catch {} }
}
async function orbSend(buildData, existing=null) {
  for (;;) {
    const data=typeof buildData==='function'?buildData():{...buildData,...(Array.isArray(buildData.rolls)?{rolls:[...buildData.rolls]}:{})};
    try {
      const message=existing ? await existing.update(data) : await ChatMessage.create(data,{keepId:true});
      if (!message) throw new Error('Сервер не підтвердив створення картки.');
      return message;
    } catch (error) {
      console.error('Chromatic Orb | Card data retained',data,error);
      const retry=await foundry.applications.api.DialogV2.wait({window:{title:'Chromatic Orb · картка'},
        content:'<p>Картку не підтверджено. Перевір чат перед повторенням. Кидки збережено в пам’яті та консолі.</p>',
        buttons:[{action:'retry',label:'Повторити надсилання',default:true,callback:()=>true},
          {action:'cancel',label:'Завершити',callback:()=>false}],rejectClose:false});
      if (!retry) { globalThis[Symbol.for('fantik.chromaticOrb.unsent')]=data; error.orbDeliveryCancelled=true; throw error; }
    }
  }
}

function orbUnits() {
  const units=String(globalThis.canvas?.scene?.grid?.units??'ft').toLowerCase();
  return {units,metric:/^(m|м|met(?:er|re)s?|метр[иів]*)$/.test(units)};
}
// Chromatic Orb: 90 ft (27 m) initial range, 30 ft (9 m) leap range.
function orbRange() { return (orbUnits().metric?9:30)*(orbState.index?1:3); }
function orbNearestCell(token,other) {
  const g=Number(canvas.grid.size||100),c=token.center??token;
  if (!Number.isFinite(token.w) || !Number.isFinite(token.h) || (token.w<=g && token.h<=g)) return c;
  const o=other?.center??other??c,hw=g/2;
  const x=token.w>g ? Math.max(token.x+hw,Math.min(o.x,token.x+token.w-hw)) : c.x;
  const y=token.h>g ? Math.max(token.y+hw,Math.min(o.y,token.y+token.h-hw)) : c.y;
  return {x,y};
}
function orbDistance(a,b) {
  if (!a || !b || !orbSceneReady()) return null;
  try { return canvas.grid.measurePath([orbNearestCell(a,b),orbNearestCell(b,a)]).distance; } catch { return null; }
}
function orbTargetStatus(t) {
  const committing=arguments[1]?.committing;
  const planning=orbState.phase==='plan' && !committing;
  const used=orbState.used.has(orbIdentity(t)) || (planning && orbState.queue.some(q=>orbIdentity(q.target)===orbIdentity(t)));
  const origin=planning ? orbState.queue.at(-1)?.target ?? orbCasterToken : orbState.origin;
  const distance=orbDistance(origin,t);
  const limit=planning && orbState.queue.length ? (orbUnits().metric?9:30) : orbRange();
  const out=distance!=null && distance>limit+1e-6;
  return {allowed:!used && (!out || orbState.overrideRange),used,out,distance};
}
function orbHit(event) {
  if (!orbSceneReady()) return null;
  const p=canvas.canvasCoordinatesFromClient({x:event.clientX,y:event.clientY});
  const list=canvas.tokens.placeables;
  for (let i=list.length-1;i>=0;i--) {
    const t=list[i];
    if (t.actor && t.isVisible && t.visible!==false && p.x>=t.x && p.x<=t.x+t.w && p.y>=t.y && p.y<=t.y+t.h) return t;
  }
  return null;
}
function orbRefresh() { orbUI?.render(); orbVisual?.refresh(); }

function orbCreateUI() {
  const root=document.createElement('section');root.id='fantik-orb-chain';root.setAttribute('aria-label','Chromatic Orb');
  root.innerHTML=`<style>
  #fantik-orb-chain{--orb:#b6a3ff;position:fixed;z-index:10000;left:50%;bottom:95px;transform:translateX(-50%);width:390px;max-width:calc(100vw - 24px);padding:14px;box-sizing:border-box;border:1px solid #84765e;border-radius:10px;background:#202326fa;color:#f4efe5;box-shadow:0 12px 42px #0008;font:12px/1.4 sans-serif;pointer-events:auto}
  #fantik-orb-chain *{box-sizing:border-box}#fantik-orb-chain [hidden]{display:none!important}
  #fantik-orb-chain button,#fantik-orb-chain select,#fantik-orb-chain input{appearance:none!important;box-shadow:none!important;font:12px/1.35 sans-serif!important;color:#f4efe5!important;background:#2b2e31!important;border:1px solid #615c52!important;border-radius:5px!important;height:30px;min-height:30px;max-width:100%;min-width:0;padding:4px 8px!important;margin:0!important;line-height:1.35!important;width:auto}
  #fantik-orb-chain button::before,#fantik-orb-chain button::after{content:none!important}#fantik-orb-chain button{cursor:pointer;display:inline-flex;align-items:center;justify-content:center;gap:4px;white-space:normal}#fantik-orb-chain button:disabled{opacity:.5;cursor:default}#fantik-orb-chain button:hover{border-color:#d2ba86!important}#fantik-orb-chain button:focus-visible,#fantik-orb-chain select:focus-visible,#fantik-orb-chain input:focus-visible{outline:2px solid #d2ba86;outline-offset:2px}
  #fantik-orb-chain header{display:flex;align-items:center;gap:7px;margin-bottom:12px}#fantik-orb-chain [data-drag]{flex:1;cursor:grab;touch-action:none;user-select:none}#fantik-orb-chain .orb-title{font:18px Georgia,serif}#fantik-orb-chain .orb-muted{font:10px/1.4 sans-serif;color:#b5b2a9}
  #fantik-orb-chain .orb-cast{display:grid;grid-template-columns:1fr 1fr;gap:8px}#fantik-orb-chain .orb-field{display:grid;gap:4px;min-width:0;font-size:10px;color:#c2bcad}#fantik-orb-chain .orb-field select{width:100%}
  #fantik-orb-chain [data-toggle]{justify-content:flex-start;border:0!important;background:transparent!important;padding:4px 0!important;font-size:11px!important}#fantik-orb-chain [data-toggle] i{width:27px;height:15px;background:#535353;border-radius:9px;position:relative;display:inline-block;flex:none;margin-right:3px}#fantik-orb-chain [data-toggle] i:after{content:'';position:absolute;left:2px;top:2px;width:11px;height:11px;border-radius:50%;background:#d2cec4}#fantik-orb-chain [data-toggle][aria-checked=true] i{background:#9e885a}#fantik-orb-chain [data-toggle][aria-checked=true] i:after{left:14px;background:#fff1cb}
  #fantik-orb-chain .orb-switches{display:flex;align-items:center;justify-content:space-between;gap:8px}#fantik-orb-chain .orb-modes{display:grid;grid-template-columns:1fr 1fr 1fr;gap:0;margin-top:9px}#fantik-orb-chain .orb-modes button{border-radius:0!important;font-size:11px!important}#fantik-orb-chain .orb-modes button:first-child{border-radius:5px 0 0 5px!important}#fantik-orb-chain .orb-modes button:last-child{border-radius:0 5px 5px 0!important}#fantik-orb-chain .orb-modes button[aria-pressed=true]{background:#d4bf8f!important;color:#202326!important;border-color:#d4bf8f!important}
  #fantik-orb-chain [data-settings]{position:absolute;bottom:calc(100% + 8px);left:0;width:100%;max-height:55vh;overflow:auto;background:#25282c;border:1px solid #84765e;border-radius:9px;padding:14px;box-shadow:0 8px 25px #0007}#fantik-orb-chain .orb-setting{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1.1fr);gap:10px;align-items:center;margin-bottom:10px}#fantik-orb-chain .orb-setting select,#fantik-orb-chain .orb-setting input{width:100%}#fantik-orb-chain [data-status]{padding-top:8px;min-height:26px;color:#dcc89e;overflow-wrap:anywhere}
  #fantik-orb-chain .orb-actions{display:contents}#fantik-orb-chain .orb-primary{background:#d4bf8f!important;color:#202326!important;border-color:#d4bf8f!important;font-weight:600!important}#fantik-orb-chain .orb-footer{display:flex;flex-wrap:nowrap;gap:5px;margin-top:9px;padding-top:8px;border-top:1px solid #4f4d46}#fantik-orb-chain .orb-footer button{flex:1 1 auto;white-space:nowrap;font-size:10px!important;padding:4px!important;background:transparent!important}#fantik-orb-chain .orb-footer button.orb-primary{background:#d4bf8f!important}#fantik-orb-chain .orb-footer [data-undo]{flex:0 0 25px}
  </style><header><div data-drag><div class="orb-title">Chromatic Orb</div><div class="orb-muted" data-counter></div></div><button type="button" data-gear aria-label="Налаштування">⚙</button><button type="button" data-end aria-label="Завершити">×</button></header>
  <div class="orb-cast"><label class="orb-field">Чарунка<select name="level">${Array.from({length:9},(_,i)=>`<option value="${i+1}">${i+1} рівень</option>`).join('')}${orbCaster?.system.spells?.pact?`<option value="pact">Магія пакту · ${Number(orbCaster.system.spells.pact.level)||1}</option>`:''}</select></label><label class="orb-field">Стихія<select name="type">${Object.entries(orbTypes).map(([v,t])=>`<option value="${v}">${t.label}</option>`).join('')}</select></label></div>
  <div class="orb-switches"><button type="button" data-toggle="consume" role="switch" aria-checked="false"><i></i><span>Списати чарунку</span></button><button type="button" data-toggle="range" role="switch" aria-checked="false"><i></i><span>Ігнорувати відстань</span></button></div>
  <div class="orb-modes" role="group" aria-label="Режим атаки"><button type="button" data-mode="dis">Завада</button><button type="button" data-mode="normal">Нормальна</button><button type="button" data-mode="adv">Перевага</button></div>
  <div data-settings hidden>
  ${orbState.sources.length?`<label class="orb-setting"><span>Джерело заклять</span><select name="ability">${orbState.sources.map(s=>`<option value="${s.value}">${s.label}</option>`).join('')}</select></label>`:''}
  <label class="orb-setting" data-manual><span>Бонус атаки</span><input name="bonus" type="number" step="1" placeholder="Бонус"></label>
  <div class="orb-setting"><span>Анімації JB2A</span><button type="button" data-toggle="effects" role="switch"><i></i><span>Увімкнено</span></button></div>
  </div><div data-status role="status" aria-live="polite"></div>
  <div class="orb-footer"><div class="orb-actions" data-actions></div><button type="button" data-untargeted>Без цілі</button><button type="button" data-card>Лише картка в чат</button></div>`;
  document.body.append(root);
  const field=n=>root.querySelector(`[name="${n}"]`);field('type').value=orbState.type;
  if(field('ability'))field('ability').value=orbState.ability;
  let waiter,closed=false,drag=null,actionKey=null,moveRaf=null,pendingMove=null;
  const signal=value=>{if(waiter){const resolve=waiter;waiter=null;resolve(value);}};
  const board=()=>globalThis.canvas?.app?.view??globalThis.canvas?.app?.canvas??document.getElementById('board');
  const initialBoard=board(),aimClass=`fantik-orb-aim-${orbState.castId}`;
  const aimStyle=document.createElement('style');root.append(aimStyle);let cursorColor=null;
  function syncCursor(planning){
    initialBoard?.classList.toggle(aimClass,planning&&orbSceneReady());
    if(!planning)return;
    const color=orbState.hover&&orbState.hoverStatus&&!orbState.hoverStatus.allowed?'#ff746e':orbTypes[orbState.type].color;
    if(color===cursorColor)return;cursorColor=color;
    const ticks='M2 16H10M22 16H30M16 2V10M16 22V30';
    const svg=`<svg xmlns="http://www.w3.org/2000/svg" width="32" height="32" viewBox="0 0 32 32"><g fill="none" stroke-linecap="round"><circle cx="16" cy="16" r="9" stroke="#10151c" stroke-width="4"/><circle cx="16" cy="16" r="9" stroke="${color}" stroke-width="1.8"/><path d="${ticks}" stroke="#10151c" stroke-width="4"/><path d="${ticks}" stroke="${color}" stroke-width="1.8"/></g><circle cx="16" cy="16" r="1.5" fill="${color}" stroke="#10151c" stroke-width=".7"/></svg>`;
    aimStyle.textContent=`.${aimClass}{cursor:url("${orbSvgUri(svg)}") 16 16,crosshair!important;}`;
  }
  function hint(text){root.querySelector('[data-status]').textContent=text;}
  const onPointer=event=>{
    if(event.button!==0||event.target!==board()||orbState.phase!=='plan')return;
    event.preventDefault();event.stopImmediatePropagation();const target=orbHit(event);if(!target)return;
    const status=orbTargetStatus(target);if(!status.allowed){hint(status.used?'Ця істота вже у черзі.':orbState.queue.length?'Поза радіусом перескоку.':'Поза дистанцією закляття.');return;}
    signal({action:'add',target});
  };
  const flushMove=()=>{
    moveRaf=null;const event=pendingMove;pendingMove=null;
    if(!event||closed)return;
    const target=event.target===board()&&orbState.phase==='plan'?orbHit(event):null;
    if(target!==orbState.hover){
      orbState.hover=target;
      orbState.hoverStatus=target?orbTargetStatus(target):null;
      orbRefresh();
    }
  };
  const onMove=event=>{
    if(drag){root.style.left=`${Math.max(8,Math.min(innerWidth-root.offsetWidth-8,event.clientX-drag.x))}px`;root.style.top=`${Math.max(8,Math.min(innerHeight-root.offsetHeight-8,event.clientY-drag.y))}px`;return;}
    if(orbState.phase!=='plan')return;
    pendingMove=event;
    if(moveRaf===null)moveRaf=requestAnimationFrame(flushMove);
  };
  const onUp=()=>drag=null;
  const onKey=event=>{
    if(event.key==='Escape'&&orbState.phase!=='rolling'){event.preventDefault();event.stopImmediatePropagation();signal({action:'end'});}
    if(event.key==='Backspace'&&!/INPUT|SELECT|TEXTAREA/.test(event.target?.tagName)&&orbState.phase==='plan'){event.preventDefault();signal({action:'undo'});}
  };
  root.querySelector('[data-gear]').onclick=()=>{root.querySelector('[data-settings]').hidden=!root.querySelector('[data-settings]').hidden;};
  root.querySelector('[data-end]').onclick=()=>{if(orbState.phase==='rolling'){orbRun.stop=true;hint('Завершення після кидка…');}else signal({action:'end'});};
  root.querySelector('[data-card]').onclick=()=>signal({action:'cast',target:null,cardOnly:true});
  root.querySelector('[data-untargeted]').onclick=()=>signal({action:'cast',target:null});
  root.querySelector('[data-drag]').onpointerdown=event=>{if(event.button!==0)return;event.preventDefault();const r=root.getBoundingClientRect();drag={x:event.clientX-r.left,y:event.clientY-r.top};root.style.left=`${r.left}px`;root.style.top=`${r.top}px`;root.style.bottom='auto';root.style.transform='none';};
  root.querySelectorAll('[data-mode]').forEach(b=>b.onclick=()=>{
    orbState.mode=b.dataset.mode;
    if(orbState.phase==='decision'&&orbState.queue[orbState.index])orbState.queue[orbState.index].mode=orbState.mode;
    render();
  });
  root.querySelectorAll('[data-toggle]').forEach(b=>b.onclick=()=>{
    const key={consume:'consume',effects:'effects',range:'overrideRange'}[b.dataset.toggle];
    orbState[key]=!orbState[key];
    if(key==='overrideRange'&&orbState.hover)orbState.hoverStatus=orbTargetStatus(orbState.hover);
    if(key==='effects')void orbVisual?.refreshEffects();
    orbRefresh();
  });
  root.addEventListener('change',event=>{
    const name=event.target.name;
    if(name==='level'&&!orbState.committed){
      const pact=field('level').value==='pact';
      orbState.level=pact?Math.max(1,Math.min(9,Number(orbCaster?.system.spells?.pact?.level)||1)):Number(field('level').value);
      orbState.slotKey=pact?'pact':`spell${orbState.level}`;
      orbState.queue=orbState.queue.slice(0,orbState.level+1);orbState.consume=orbCanPay();
    }
    if(name==='type'&&!orbState.committed){orbState.type=field('type').value;orbRememberType(orbState.type);}
    if(name==='ability'){orbState.ability=field('ability').value;orbState.attackAvailable=!!orbAttackData();}
    if(name==='bonus'){orbState.manualBonus=field('bonus').value;orbState.attackAvailable=!!orbAttackData();}
    orbRefresh();
  });
  window.addEventListener('pointerdown',onPointer,true);window.addEventListener('pointermove',onMove,true);window.addEventListener('pointerup',onUp,true);window.addEventListener('pointercancel',onUp,true);window.addEventListener('keydown',onKey,true);
  function render(){
    if(closed)return;const rolling=orbState.phase==='rolling',planning=orbState.phase==='plan';syncCursor(planning);
    root.querySelector('[data-counter]').textContent=planning?`Цілі ${orbState.queue.length} / ${orbState.level+1}`:`Крок ${orbState.index} / ${orbState.queue.length||1}`;
    for(const name of ['level','type','ability','bonus'])if(field(name))field(name).disabled=orbState.committed||rolling;
    root.querySelector('[data-toggle=consume]').disabled=orbState.committed||rolling;
    for(const b of root.querySelectorAll('[data-toggle]')){const key={consume:'consume',effects:'effects',range:'overrideRange'}[b.dataset.toggle];b.setAttribute('aria-checked',String(orbState[key]));if(key==='effects')b.querySelector('span').textContent=orbState[key]?'Увімкнено':'Вимкнено';}
    for(const b of root.querySelectorAll('[data-mode]')){b.disabled=rolling;b.setAttribute('aria-pressed',String(b.dataset.mode===orbState.mode));}
    root.querySelector('[data-card]').disabled=rolling||orbState.committed;
    root.querySelector('[data-untargeted]').disabled=rolling;
    root.querySelector('[data-toggle=consume]').title=orbState.committed?({spent:'Списано',none:'Без списання',uncertain:'Перевір вручну'}[orbState.resources]):orbCanPay()?'':'Ресурс недоступний — можна кинути без списання';
    // Use cached attackAvailable so hover changes never invoke orbCaster.getRollData() (avoids Midi-QOL cloning overhead).
    root.querySelector('[data-manual]').hidden=!!(orbState.attackAvailable&&orbCaster&&orbState.sources.length&&!orbState.manualBonus);
    if(!orbState.attackAvailable&&!orbState.sources.length)root.querySelector('[data-settings]').hidden=false;
    // Keep status visible in decision phase too so doubles & next-target hints are actually shown!
    root.querySelector('[data-status]').hidden=false;
    if(rolling)hint('Кубики…');
    else if(planning){const t=orbState.hover,st=orbState.hoverStatus;hint(t?`${t.name}${st?.distance!=null?` · ${Math.round(st.distance*10)/10} ${orbUnits().units}`:''}${st?.used?' · уже в черзі':st?.out?' · поза радіусом':''}`:!orbSceneReady()?'Без сцени · доступний кидок без цілі':orbState.queue.length?'Обери наступну ціль або почни кидки':'Обери цілі по черзі на сцені');}
    else{const row=orbState.last;hint(!orbMaySee()?'Результат бачить майстер':orbState.index>=orbState.queue.length?'Чергу завершено':row?.natural===1?'Натуральна 1 · завершити':row?.doubles.length?`Дубль ${row.doubles.join(', ')} · наступна: ${orbState.queue[orbState.index]?.target.name??'—'}`:'Без дубля · завершити');}
    const nextActionKey=JSON.stringify([orbState.phase,!!orbState.queue.length,
      orbState.index<orbState.queue.length,orbMaySee(),!!orbState.last?.doubles.length,
      orbState.last?.natural===1]);
    if(nextActionKey===actionKey)return;
    actionKey=nextActionKey;
    const actions=root.querySelector('[data-actions]');actions.replaceChildren();
    const button=(label,action,primary=false)=>{const b=document.createElement('button');b.type='button';b.textContent=label;if(primary)b.className='orb-primary';b.onclick=()=>signal(action);actions.append(b);};
    if(rolling)return;
    if(planning){if(orbState.queue.length){button('Почати кидки',{action:'start'},true);button('↶',{action:'undo'});actions.lastChild.dataset.undo='';actions.lastChild.title='Назад · Backspace';}button('Скасувати',{action:'end'});}
    else{
      const row=orbState.last,canLeap=orbState.index<orbState.queue.length;
      const recommendEnd=orbMaySee()&&(!row?.doubles.length||row.natural===1);
      if(canLeap)button(orbMaySee()?'Стрибок':'Стрибок за вказівкою GM',{action:'leap'},!recommendEnd);
      button('Завершити',{action:'end'},!canLeap||recommendEnd);
    }
  }
  return {render,hint,signal,wait:()=>new Promise(resolve=>waiter=resolve),destroy(){
    closed=true;if(moveRaf!==null)cancelAnimationFrame(moveRaf);signal({action:'end'});root.remove();
    window.removeEventListener('pointerdown',onPointer,true);window.removeEventListener('pointermove',onMove,true);window.removeEventListener('pointerup',onUp,true);window.removeEventListener('pointercancel',onUp,true);window.removeEventListener('keydown',onKey,true);
    initialBoard?.classList.remove(aimClass);
  }};
}

function orbCreateVisual() {
  if(!orbSceneReady()||!canvas.clientCoordinatesFromCanvas)return null;
  const ns='http://www.w3.org/2000/svg',svg=document.createElementNS(ns,'svg');
  svg.setAttribute('aria-hidden','true');svg.style.cssText='position:fixed;inset:0;width:100vw;height:100vh;z-index:79;pointer-events:none;overflow:hidden;';
  svg.innerHTML='<g data-range><path data-range-shadow fill="none" stroke="#111820" stroke-opacity=".8" stroke-width="6" stroke-linejoin="round"/><path data-range-tint fill="#b6a3ff" fill-opacity=".075" stroke="#b6a3ff" stroke-opacity=".95" stroke-width="2.5" stroke-linejoin="round"/><text text-anchor="middle" fill="#f5f1e9" stroke="#111820" stroke-width="5" stroke-linejoin="round" paint-order="stroke" font-family="sans-serif" font-size="12" font-weight="600"></text></g><g data-markers></g><path data-route fill="none" stroke="#d8c899" stroke-opacity=".65" stroke-width="1.5"/><path data-hover fill="none" stroke="#e7dfcd" stroke-opacity=".6" stroke-dasharray="3 6"/>';
  document.body.append(svg);
  const rangeEl=svg.querySelector('[data-range]'),rangeShadow=svg.querySelector('[data-range-shadow]'),rangeTint=svg.querySelector('[data-range-tint]'),rangeText=rangeEl.querySelector('text');
  const markersEl=svg.querySelector('[data-markers]'),routeEl=svg.querySelector('[data-route]'),hoverEl=svg.querySelector('[data-hover]');
  const setAttr=(el,k,v)=>{v=String(v);if(el.getAttribute(k)!==v)el.setAttribute(k,v);};
  let frame=null,dead=false,effectToken=null,serial=Promise.resolve(),lastMarkers='',cleanup=null;
  const name=`fantik-orb-${game.user.id}-${orbState.castId}`;
  const routeName=`${name}-route`;
  const reduced=window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  const publicCast=!orbState.privacy.blind&&!orbState.privacy.whisper.length;
  const sharedRoute=orbCreateSharedRoute(routeName,publicCast,()=>refresh());
  const canAnimate=()=>orbState.effects&&!reduced&&game.modules.get('sequencer')?.active&&typeof Sequence!=='undefined'&&typeof Sequencer!=='undefined';
  const available=keys=>keys.find(key=>{try{return !!Sequencer.Database.getEntry(key);}catch{return false;}});
  const colors={acid:'dark_green',poison:'dark_green',cold:'blue',fire:'orange',lightning:'purple',thunder:'dark_purple'};
  async function stop(){
    if(typeof Sequencer!=='undefined')try{await orbWithTimeout(Sequencer.EffectManager.endEffects({name,sceneId:orbScene}),1000);}catch{}
  }
  async function hold(token){
    await stop();effectToken=token;
    if(dead||!token||!canAnimate()||!orbSceneReady())return;
    const c=colors[orbState.type];
    const key=available(['jb2a.energy_strands.overlay.grey.01',`jb2a.energy_strands.overlay.${c}.01`]);
    if(!key)return;
    // Use finite duration (no .persist()/.temporary()): avoids DB writes and Sequencer 4.2.3 .temporary() non-owner ticker crash!
    try {
      Promise.resolve(new Sequence().effect().file(key).tint(orbTypes[orbState.type].vfx).attachTo(token).scaleToObject(1.4).opacity(.8)
        .duration(120000).name(name).fadeIn(200).fadeOut(250)
        .play({local:!publicCast})).catch(error=>console.warn('Chromatic Orb | Loop unavailable',error));
    } catch(error){console.warn('Chromatic Orb | Loop unavailable',error);}
  }
  function enqueue(fn){serial=serial.then(()=>dead?undefined:fn()).catch(e=>console.warn('Chromatic Orb | JB2A unavailable',e));return serial;}
  function point(t){return canvas.clientCoordinatesFromCanvas(t.center??t);}
  // Event-driven overlay draw (0 rAF/sec idle; only runs on state change, hover change, canvasPan, or resize).
  function draw(){
    frame=null;
    if(dead)return;
    if(!orbSceneReady()){void destroy();return;}
    const liveToken=t=>t?.id&&canvas.tokens.get(t.id)&&t.center?t:null;
    const planning=orbState.phase==='plan',origin=liveToken(planning?(orbState.queue.at(-1)?.target??orbCasterToken):orbState.origin);
    rangeEl.style.display=planning&&origin?'':'none';
    if(planning&&origin){
      const p=point(origin),limit=orbState.queue.length?(orbUnits().metric?9:30):orbRange();
      const gDist=Number(canvas.scene.grid.distance||5),gSize=Number(canvas.grid.size||100);
      const halfUnits=Math.max(Number(origin.w)||gSize,Number(origin.h)||gSize)/2/gSize*gDist;
      let pathD='',labelX=Math.round(p.x),labelY=Math.round(p.y)-12;
      const poly=typeof canvas.grid?.getCircle==='function'?canvas.grid.getCircle(origin.center,limit+halfUnits):null;
      if(Array.isArray(poly)&&poly.length>=3){
        const pts=[];
        if(typeof poly[0]==='number'){for(let i=0;i+1<poly.length;i+=2)pts.push(point({x:poly[i],y:poly[i+1]}));}
        else{for(const pt of poly)pts.push(point(pt));}
        let minY=Infinity;
        for(const pt of pts)if(pt.y<minY)minY=pt.y;
        const cellPx=Math.abs(point({x:origin.center.x+gSize,y:origin.center.y}).x-p.x);
        const cr=pts.length<=16?Math.max(4,Math.min(22,cellPx*.35)):0;
        if(cr>0){
          const n=pts.length,segs=[];
          for(let i=0;i<n;i++){
            const prev=pts[(i+n-1)%n],cur=pts[i],next=pts[(i+1)%n];
            const d1=Math.hypot(cur.x-prev.x,cur.y-prev.y)||1,d2=Math.hypot(next.x-cur.x,next.y-cur.y)||1;
            const r=Math.min(cr,d1*.25,d2*.25);
            const x1=Math.round(cur.x-(cur.x-prev.x)*r/d1),y1=Math.round(cur.y-(cur.y-prev.y)*r/d1);
            const x2=Math.round(cur.x+(next.x-cur.x)*r/d2),y2=Math.round(cur.y+(next.y-cur.y)*r/d2);
            segs.push(`${i?'L':'M'}${x1} ${y1} Q${Math.round(cur.x)} ${Math.round(cur.y)} ${x2} ${y2}`);
          }
          pathD=segs.join(' ')+' Z';
        }else{
          pathD=pts.map((pt,i)=>`${i?'L':'M'}${Math.round(pt.x)} ${Math.round(pt.y)}`).join(' ')+' Z';
        }
        labelY=Math.round(minY)-12;
      }else{
        const radius=(limit+halfUnits)/gDist*gSize;
        const edge=point({x:origin.center.x+radius,y:origin.center.y}),r=Math.round(Math.abs(edge.x-p.x));
        const cx=Math.round(p.x),cy=Math.round(p.y);
        pathD=`M${cx-r} ${cy}a${r} ${r} 0 1 0 ${r*2} 0a${r} ${r} 0 1 0 ${-r*2} 0`;
        labelY=cy-r-12;
      }
      setAttr(rangeShadow,'d',pathD);setAttr(rangeTint,'d',pathD);
      const col=orbTypes[orbState.type].color;
      setAttr(rangeTint,'fill',col);setAttr(rangeTint,'stroke',col);
      setAttr(rangeText,'x',labelX);setAttr(rangeText,'y',labelY);
      const txt=`${limit} ${orbUnits().units}`;if(rangeText.textContent!==txt)rangeText.textContent=txt;
    }
    // Build markers only for live queued targets + current hover (no full-scene token loop or measurePath in draw!).
    let mHtml='';
    const seen=new Set();
    for(let i=0;i<orbState.queue.length;i++){
      const t=liveToken(orbState.queue[i].target);if(!t)continue;seen.add(t.id);
      const p=point(t),edge=point({x:t.x+t.w,y:t.y+t.h}),size=Math.max(18,Math.round(Math.abs(edge.x-p.x)+5));
      const px=Math.round(p.x),py=Math.round(p.y),isHover=planning&&t===orbState.hover;
      const stroke=isHover&&orbState.hoverStatus&&!orbState.hoverStatus.allowed?'#d98981':'#dac597';
      mHtml+=`<g><circle cx="${px}" cy="${py}" r="${size}" fill="none" stroke="${stroke}" stroke-width="${isHover?2:1}"/><text x="${px+size}" y="${py-size}" fill="#fff1cf" font-size="13" stroke="#202326" stroke-width="4" paint-order="stroke">${i+1}</text></g>`;
    }
    const hoverTok=liveToken(orbState.hover);
    if(planning&&hoverTok&&!seen.has(hoverTok.id)){
      const t=hoverTok,p=point(t),edge=point({x:t.x+t.w,y:t.y+t.h}),size=Math.max(18,Math.round(Math.abs(edge.x-p.x)+5));
      const stroke=orbState.hoverStatus&&!orbState.hoverStatus.allowed?'#d98981':'#dac597';
      mHtml+=`<g><circle cx="${Math.round(p.x)}" cy="${Math.round(p.y)}" r="${size}" fill="none" stroke="${stroke}" stroke-width="2"/></g>`;
    }
    if(mHtml!==lastMarkers){markersEl.innerHTML=mHtml;lastMarkers=mHtml;}
    const routeTokens=[liveToken(orbCasterToken),...orbState.queue.map(q=>liveToken(q.target))].filter(Boolean);
    if(planning)sharedRoute.sync(routeTokens);
    const points=routeTokens.map(point);
    routeEl.style.display=sharedRoute.visible?'none':'';
    setAttr(routeEl,'d',points.map((p,i)=>`${i?'L':'M'}${Math.round(p.x)} ${Math.round(p.y)}`).join(' '));
    const liveOrigin=liveToken(origin);
    if(planning&&liveOrigin&&hoverTok){const a=point(liveOrigin),b=point(hoverTok);setAttr(hoverEl,'d',`M${Math.round(a.x)} ${Math.round(a.y)}L${Math.round(b.x)} ${Math.round(b.y)}`);}
    else setAttr(hoverEl,'d','');
  }
  function refresh(){if(!dead&&frame===null)frame=requestAnimationFrame(draw);}
  const hooks=[['canvasPan',Hooks.on('canvasPan',refresh)],['updateToken',Hooks.on('updateToken',refresh)]];
  window.addEventListener('resize',refresh);
  function destroy(){
    if(cleanup)return cleanup;
    dead=true;if(frame!==null)cancelAnimationFrame(frame);svg.remove();
    window.removeEventListener('resize',refresh);
    for(const [ev,id] of hooks)Hooks.off(ev,id);
    // Do NOT queue behind serial (which might hold an in-flight animation) — stop effects directly with bounded timeout.
    cleanup=Promise.allSettled([sharedRoute.destroy(),stop()]);
    return cleanup;
  }
  refresh();
  return {refresh,destroy,clear:()=>Promise.allSettled([sharedRoute.destroy(),enqueue(async()=>{effectToken=null;await stop();})]),refreshEffects:()=>enqueue(()=>hold(effectToken)),
    fly:(a,b)=>enqueue(async()=>{
      void sharedRoute.destroy();
      await stop();if(dead||!orbSceneReady())return;
      if(canAnimate()&&a&&b){const c=colors[orbState.type];const key=available([
        'jb2a.energy_strands.range.standard.grey.01',`jb2a.energy_strands.range.standard.${c}.01`,`jb2a.eldritch_blast.${c}`]);
        if(key)await orbWithTimeout(new Sequence().effect().file(key).tint(orbTypes[orbState.type].vfx).atLocation(a).stretchTo(b).fadeOut(150).play({local:!publicCast}),2500);
      }
      await hold(b);
    })};
}

// Non-blocking shared route preview via Sequencer vector polygons (0 <video>, zero createSequencerEffect deadlocks).
function orbCreateSharedRoute(name,publicCast,onChange) {
  let dead=false,signature='',revision=0,timer=null,visible=false,cleanup=null;
  const setVisible=next=>{if(visible!==next){visible=next;onChange?.();}};
  const available=()=>publicCast&&game.modules.get('sequencer')?.active
    &&typeof Sequence!=='undefined'&&typeof Sequencer!=='undefined';
  async function stop(){
    setVisible(false);
    if(typeof Sequencer!=='undefined')try{await orbWithTimeout(Sequencer.EffectManager.endEffects({name,sceneId:orbScene}),1000);}catch{}
  }
  async function render(points,version){
    await stop();
    if(dead||version!==revision||!available()||!orbSceneReady()||points.length<2)return;
    const sequence=new Sequence();
    // Never use .temporary() here: on non-owner clients Sequencer looks up {x:0,y:0} in TemporaryPositionsContainer -> undefined -> freezes PIXI ticker!
    const effect=sequence.effect().atLocation({x:0,y:0}).aboveLighting()
      .duration(120000).name(name);
    let segments=0;
    for(let i=1;i<points.length;i++){
      const a=points[i-1],b=points[i],dx=b.x-a.x,dy=b.y-a.y,length=Math.hypot(dx,dy);
      if(!length)continue;
      const x=-dy/length*.85,y=dx/length*.85;
      effect.shape('polygon',{points:[[a.x+x,a.y+y],[b.x+x,b.y+y],[b.x-x,b.y-y],[a.x-x,a.y-y]],
        fillColor:'#d8c899',fillAlpha:.65,lineSize:0});
      segments++;
    }
    if(!segments)return;
    // Fire-and-forget persistent play() — never await createSequencerEffect or effect lifetime!
    setVisible(true);
    try{Promise.resolve(sequence.play({local:false})).catch(error=>{setVisible(false);console.warn('Chromatic Orb | Shared route',error);});}catch(error){setVisible(false);console.warn('Chromatic Orb | Shared route',error);}
  }
  function sync(tokens){
    if(dead)return;
    const points=available()?tokens.filter(t=>canvas.tokens.get(t.id)&&t.isVisible)
      .map(t=>({x:Math.round(t.center.x),y:Math.round(t.center.y)})):[];
    const next=JSON.stringify(points);if(next===signature)return;
    signature=next;revision++;
    clearTimeout(timer);
    const ver=revision;
    timer=setTimeout(()=>{timer=null;void render(points,ver);},120);
  }
  return {sync,get visible(){return visible;},destroy(){
    if(cleanup)return cleanup;
    dead=true;revision++;clearTimeout(timer);
    cleanup=stop();return cleanup;
  }};
}
