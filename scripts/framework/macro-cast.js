// One stable context per invocation, including the synthetic actor of an unlinked token.
export const escapeHTML = value => String(value ?? '').replace(/[&<>"']/g,
    c => ({'&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;'}[c]));

async function selectCaster(name) {
    const selected = Array.from(globalThis.canvas?.tokens?.controlled ?? []).filter(t => t.actor);
    if (selected.length === 1) return {actor:selected[0].actor, token:selected[0]};
    if (!selected.length) {
        const actor = game.user.character ?? null;
        const tokens = (globalThis.canvas?.tokens?.placeables ?? []).filter(t => actor && t.actor === actor && t.isVisible);
        return {actor, token:tokens.length === 1 ? tokens[0] : null};
    }
    const id = await foundry.applications.api.DialogV2.wait({
        window:{title:name + ' · заклинач'}, rejectClose:false,
        content:'<select name="caster">' + selected.map((t,i) =>
            `<option value="${i}">${escapeHTML(t.name)}</option>`).join('') +
            '<option value="manual">Без персонажа</option></select>',
        buttons:[
            {action:'choose', label:'Обрати', default:true, callback:(_,b) => b.form.elements.caster.value},
            {action:'cancel', label:'Скасувати', callback:() => null}
        ]
    });
    if (id === 'manual') return {actor:null, token:null};
    const token = selected[id];
    return token ? {actor:token.actor, token} : null;
}

async function resolve({name='Закляття', item, activity, baseLevel, rollMode} = {}) {
    const selected = await selectCaster(name);
    if (!selected) return null;
    const {actor, token} = selected;
    // Only an explicit binding may spend charges. A similarly named item isn't proof.
    item ??= activity?.item;
    const bound = !!item;
    if (!actor?.uuid || item?.actor?.uuid !== actor.uuid) item = null;
    if (!item || activity?.item?.uuid !== item.uuid || activity?.actor?.uuid !== actor.uuid) activity = null;
    const attacks = Array.from(item?.system.activities?.values?.() ?? []).filter(a => a.type === 'attack');
    if (!activity && attacks.length === 1) activity = attacks[0];
    baseLevel ??= item?.type === 'spell' ? item.system.level : 0;
    if (!Number.isInteger(baseLevel) || baseLevel < 0 || baseLevel > 9) throw new RangeError('Невірний рівень закляття.');
    const system = actor?.system;
    const sources = new Set([activity?.attack?.ability, item?.system.ability, system?.attributes?.spellcasting]);
    for (const cls of Object.values(actor?.spellcastingClasses ?? {})) {
        sources.add(cls.spellcasting?.ability ?? cls.system?.spellcasting?.ability);
    }
    const abilities = [...sources].filter(key => key && system?.abilities?.[key]);
    const dc = activity?.save?.dc?.value ?? system?.abilities?.[abilities[0]]?.dc
        ?? system?.attributes?.spell?.dc ?? system?.attributes?.spelldc;
    const privacy = {blind:false, whisper:[]};
    ChatMessage.applyRollMode(privacy, rollMode ?? game.settings.get('core', 'rollMode'));
    const speaker = ChatMessage.getSpeaker(actor ? {actor, token:token?.document ?? null, scene:token?.document?.parent}
        : {alias:game.user.name});
    return Object.freeze({name, actor, token, item, activity, bound, abilities, baseLevel, dc, speaker, privacy});
}

function slots({actor, baseLevel}) {
    if (!baseLevel) return [{key:null, level:0, label:'Замовляння'}];
    const result = Array.from({length:10-baseLevel}, (_,i) => ({
        key:'spell'+(baseLevel+i), level:baseLevel+i, label:(baseLevel+i)+' рів.'
    }));
    const pact = actor?.system.spells?.pact;
    if (Number.isInteger(pact?.level) && pact.level >= baseLevel && pact.level <= 9) {
        result.push({key:'pact', level:pact.level, label:'Магія пакту · '+pact.level});
    }
    return result;
}

function plan(context, key) {
    const {actor, item, activity, baseLevel} = context;
    const slot = slots(context).find(s => s.key === key);
    if (!slot || !actor?.isOwner || (context.bound && !item)) return null;
    if (item) {
        if (!activity?.consume || !activity._prepareUsageConfig) return null;
        const usage = activity._prepareUsageConfig({create:false, concentration:{begin:false,end:false}, consume:{action:false},
            ...(key ? {spell:{slot:key}} : {}), scaling:slot.level-baseLevel});
        if (!usage?.hasConsumption) return null;
        if (usage.consume?.spellSlot && (!key || usage.spell?.slot !== key || !(actor.system.spells?.[key]?.value >= 1))) return null;
        if (!usage.consume?.spellSlot && !usage.consume?.resources?.length && !usage.cause?.resources) return null;
        for (const index of usage.consume?.resources ?? []) {
            const cost = activity.consumption?.targets?.[index];
            if (cost?.type === 'itemUses' && !cost.target && Number(item.system.uses?.value) === 0) return null;
        }
        return () => activity.consume(usage, {create:false, data:{}});
    }
    const value = key && actor.system.spells?.[key]?.value;
    if (!Number.isInteger(value) || value < 1) return null;
    return () => actor.update({[`system.spells.${key}.value`]:value-1});
}

function canConsume(context, key) {
    try { return !!plan(context, key); }
    catch { return false; }
}

async function spend(context, key) {
    let attempted = false;
    try {
        const update = plan(context, key);
        if (update) {
            attempted = true;
            if (await update()) return 'spent';
        }
    } catch (error) { console.warn('Fantik | Не вдалося підтвердити списання', error); }
    const proceed = await foundry.applications.api.DialogV2.wait({
        window:{title:context.name}, rejectClose:false,
        content:attempted ? '<p>Списання не підтверджено. Перевір ресурси вручну.</p>' : '<p>Ресурс недоступний.</p>',
        buttons:[
            {action:'continue', label:'Кастувати без списання', default:true, callback:() => true},
            {action:'cancel', label:'Скасувати', callback:() => false}
        ]
    });
    return proceed ? (attempted ? 'uncertain' : 'none') : 'cancelled';
}

// Cache even failures. A response lost after a successful write must never cost another slot.
const payments = new WeakMap();
function consume(context, key) {
    if (!payments.has(context)) payments.set(context, Promise.resolve().then(() => spend(context, key)));
    return payments.get(context);
}

export const cast = Object.freeze({version:1, resolve, slots, canConsume, consume});
