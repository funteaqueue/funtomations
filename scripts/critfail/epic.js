import {legacySheet} from './legacy-circles.js';
import {registerSource,syncSource} from './source.js';
import {MODULE_ID} from '../framework/constants.js';
import {spells} from './spells.js';
import {activitiesFor} from './activities.js';

export const SOURCE='FantikEL';
export const epicItem = item => item.flags?.plutonium?.source===SOURCE || item.flags?.[MODULE_ID]?.epic;
export function proficiency(level) {
    return level<=22 ? 6 : level<=26 ? 7 : 8;
}

function patchSpell(item) {
    const pl=item.flags.plutonium;
    const original=decodeURIComponent(pl.hash.split('_')[0]).toLowerCase();
    const spec=Object.entries(spells).find(([name])=>name.toLowerCase()===original)?.[1];
    if (!spec) return;
    const tier=Math.max(0,spec.level-9);
    // Keep a legal backing level. The method, not an ordinary slot, identifies the tier.
    const activities=activitiesFor(spec.key,tier,()=>foundry.utils.randomID());
    const patch={'flags.fantik-automations.epic':{key:spec.key,tier,level:spec.level}};
    if (tier) {
        patch['system.method']='fantikEpic'+tier;
        patch['system.level']=9;
        patch.name=item.name+' · Епічне коло '+tier;
    }
    // New IDs prevent a utility activity's schema from merging into an attack or save.
    for(const id of Object.keys(item._source.system.activities??{})) patch['system.activities.'+id]=new foundry.data.operators.ForcedDeletion();
    for(const [id,activity] of Object.entries(activities)) patch['system.activities.'+id]=activity;
    item.updateSource(patch);
}

// Legacy grant formulas are also used to recognize previously imported features.
export function resources(hash) {
    const [name,cls]=decodeURIComponent(hash).toLowerCase().split('_');
    if (name==='накладання епічних заклять' && ['архімаг','архонт'].includes(cls)) {
        const level='@classes.'+(cls==='архонт'?'arhont':'arhimag')+'.levels';
        return ['min(3, '+level+')','min(2, max(0, '+level+' - 3))','min(1, max(0, '+level+' - 5))'];
    }
    if (name==='божественна іскра' && cls==='вознесений') return ['floor(@classes.voznesenij.levels / 2)'];
    const grant=[['перша еволюція накладання заклять','кодекс жахіть'],
        ['друга еволюція накладання заклять','вищий кодекс жахіть'],
        ['третя еволюція накладання заклять','найвищий кодекс кошмарів']].findIndex(list=>list.includes(name));
    return Array(grant+1).fill('1');
}

function patchResource(item){
    const hash=item.flags.plutonium.hash;
    const grants=resources(hash);
    if (!grants.length||!grants[0].includes('voznesenij')) return;
    const patch={['flags.'+MODULE_ID+'.epic']:{resources:grants.length}};
    grants.forEach((max,i)=>{
        const _id=foundry.utils.randomID();
        patch['system.activities.'+_id]={_id,type:'utility',sort:1000*i,
            name:'Створити божественну іскру',
            activation:{type:'bonus',override:true},
            uses:{spent:0,max,recovery:[{period:'lr',type:'recoverAll'}]},
            consumption:{spellSlot:false,targets:[{type:'activityUses',target:'',value:'1'}]}};
    });
    item.updateSource(patch);
}

// Spell slot maxima are derived, not written to the actor. Keep the value
// stored by dnd5e (including zero), and never refill on a sheet redraw.
export function epicName(item) {
    if(item.flags?.plutonium?.source!==SOURCE) return;
    try {return decodeURIComponent(item.flags.plutonium.hash.split('_')[0]).toLowerCase();}
    catch {return item.name.toLowerCase();}
}
const tomeNames=new Set(['пакт фоліанта','pact of the tome','pact boon: pact of the tome','pact boon: pact of the tome (warlock)']);
export function boon(item) {
    if(item.type!=='feat') return;
    const name=epicName(item)??item.name.toLowerCase();
    if(tomeNames.has(name)||['pact-of-the-tome','pact-boon-pact-of-the-tome'].includes(item.system?.identifier)) return 'Пакт фоліанта';
    if(['пакт клинка','pact of the blade','pact boon: pact of the blade'].includes(name)) return 'Пакт клинка';
    if(['пакт ланцюга','pact of the chain','pact boon: pact of the chain'].includes(name)) return 'Пакт ланцюга';
}

export function pactSlots(level) {
    return {max:level>=9?7:level>=5?6:5,level:level>=8?8:level>=5?7:6};
}
export function deriveSlots(classes,features) {
    const grants=new Map();
    let tome=false;
    for(const f of features) {
        const name=epicName(f);
        if(name) grants.set(name,f);
        else if(['кодекс жахіть','вищий кодекс жахіть','найвищий кодекс кошмарів'].includes(f.name.toLowerCase())) grants.set(f.name.toLowerCase(),f);
        if(boon(f)==='Пакт фоліанта') tome=true;
    }
    const max=[0,0,0],spent=[0,0,0];
    let pact;
    for(const item of classes) {
        const level=Number(item.system.levels);
        if(!(level>=1&&level<=10)) continue;
        const cls=epicName(item);
        if(cls==='володар'&&tome) pact=pactSlots(level);
        if(['архонт','архімаг'].includes(cls)&&level>=2) {
            max[0]=Math.min(level,3);
            max[1]=Math.max(0,Math.min(level-3,2));
            max[2]=Number(level>=6);
        }
    }
    for(const [name,f] of grants) {
        const n=resources(encodeURIComponent(name)).length;
        if(n) for(let i=0;i<n;i++) max[i]++;
        // Preserve spent uses from pre-0.8.13 trackers until the first native slot update.
        if(f.flags?.[MODULE_ID]?.epic?.resources) {
            for(const act of f.system.activities??[]) {
                const match=act.name.match(/^Витратити комірку · (?:щабель|епічне коло) ([123])$/);
                if(match) spent[Number(match[1])-1]+=act.uses?.spent??0;
            }
        }
    }
    return {pact,max,spent};
}
function registerSlots() {
    const cache=new WeakMap();
    function plan(actor,spells) {
        if(actor?.type!=='character'||!game.settings.get(MODULE_ID,'epicLevels')) return;
        if(!cache.has(spells)) {
            const classes=actor.itemTypes.class.filter(epicItem);
            cache.set(spells,classes.length?deriveSlots(classes,actor.itemTypes.feat):null);
        }
        return cache.get(spells);
    }
    Hooks.on('dnd5e.preparePactSlots',(spells,actor)=>{
        const pact=plan(actor,spells)?.pact;
        if(!pact) return;
        const slot=spells.pact??={value:0};
        Object.assign(slot,pact,{type:'pact',label:CONFIG.DND5E.spellcasting.pact.label});
        slot.max=slot.override??slot.max;
        slot.value=Math.min(slot.max,slot.value);
        return false;
    });
    for(const n of [1,2,3]) {
        const key='fantikEpic'+n;
        const label='Епічне коло '+n;
        CONFIG.DND5E.spellcasting[key]={label,order:30+n,type:'single',table:{},
            cantrips:false,prepares:false,exclusive:{slots:true,spells:true}};
        CONFIG.DND5E.restTypes.long.recoverSpellSlotTypes.add(key);
        // Match the spell item's technical level to avoid an unintended upcast.
        // Only our own methods suppress the ordinary "9th Level" suffix.
        Hooks.once('ready',()=>{CONFIG.DND5E.spellcasting[key].getLabel=()=>label;});
        Hooks.on('dnd5e.prepareFantikEpic'+n+'Slots',(spells,actor)=>{
            const rules=plan(actor,spells);
            const max=rules?.max[n-1]??0;
            if(!max&&!spells[key]&&!actor?.itemTypes?.spell?.some(i=>i.system.method===key)) return false;
            // A GM-granted spell may exist without a corresponding slot source.
            const slot=spells[key]??={value:Math.max(0,max-(rules?.spent[n-1]??0)),override:null};
            Object.assign(slot,{label,type:key,max:slot.override??max,level:9});
            slot.value=Math.min(slot.value,slot.max);
            return false;
        });
    }
    // dnd5e prepares a temporary clone for the usage dialog. Offer native
    // consumption on the initial cast only, never on follow-up damage rolls.
    Hooks.on('dnd5e.preUseActivity',(act,config,dialog,message)=>{
        const item=act.item;
        const tier=item?.flags?.[MODULE_ID]?.epic?.tier;
        if(!tier||item.type!=='spell'||item.system.method!=='fantikEpic'+tier) return;
        config.scaling=false;
        if(!dialog.configure||!config.consume||config.cause||act.id!==item.system.activities.contents[0]?.id) return;
        const slot=item.system.method;
        if(!act.actor?.system.spells[slot]?.max) return;
        // The dialog creates a fresh view of the temporary activity source.
        if(item===act.actor.items.get(item.id)) return;
        act.updateSource({'consumption.spellSlot':true});
        config.spell={...config.spell,slot};
        if(config.consume!==true) config.consume.spellSlot=true;
        message.hasConsumption=config.hasConsumption=true;
    });
    // Existing builds may still have a second, independent tracker on the feature.
    Hooks.on('dnd5e.preUseActivity',activity=>{
        if(!activity.item?.flags?.[MODULE_ID]?.epic?.resources||
            !/^Витратити комірку · (?:щабель|епічне коло) [123]$/.test(activity.name)) return;
        if(!game.settings.get(MODULE_ID,'epicLevels')||!activity.actor?.system.spells?.['fantikEpic'+activity.name.at(-1)]?.max) return;
        ui.notifications.info('Epic Legacy · Відмітьте витрату чарунки на вкладці «Закляття» аркуша персонажа.');
        return false;
    });
}

export function registerEpic() {
    registerSource();
    let previous;
    const setLimit=enabled=>{
        if (enabled) {
            previous??=CONFIG.DND5E.maxLevel;
            CONFIG.DND5E.maxLevel=Math.max(30,CONFIG.DND5E.maxLevel);
        } else if (previous!=null) {
            if(CONFIG.DND5E.maxLevel===30)
                CONFIG.DND5E.maxLevel=game.modules.get('custom-dnd5e')?.active && game.settings.settings.has('custom-dnd5e.max-level')
                    ? game.settings.get('custom-dnd5e','max-level')||previous : previous;
            previous=undefined;
        }
    };
    game.settings.register(MODULE_ID,'epicLevels',{
        name:'Увімкнути Epic Legacy',
        hint:'Додає джерело EL-UA до Plutonium і піднімає межу рівня світу до 30. Для EL-UA вибирайте рівні 1–10 після 20-го. Бонус майстерності Epic Legacy діє лише для персонажів із цим престиж-класом.',
        scope:'world', config:true, type:Boolean, default:false, onChange:enabled=>{setLimit(enabled);syncSource();}
    });
    setLimit(game.settings.get(MODULE_ID,'epicLevels'));
    for(const type of ['CharacterActorSheet','NPCActorSheet']) Hooks.on('render'+type,legacySheet);
    registerSlots();
    for (const [key,label] of Object.entries({elarcane:'Арканна',elrighteous:'Праведна',elvile:'Мерзенна'}))
        CONFIG.DND5E.damageTypes[key]??={label,icon:CONFIG.DND5E.damageTypes.force.icon,color:'#9168bd'};

    // CharacterData computes proficiency in prepareBaseData, before saves, skills and effects.
    const model=CONFIG.Actor.dataModels.character.prototype;
    const prepare=model.prepareBaseData;
    model.prepareBaseData=function(...args) {
        const result=prepare.apply(this,args);
        const level=this.details.level;
        if (level>=21 && level<=30 && this.parent.items.some(i=>i.type==='class' && epicItem(i)))
            this.attributes.prof=proficiency(level);
        return result;
    };
    Hooks.on('preCreateItem', item=>{
        if (item.flags?.plutonium?.source!==SOURCE) return;
        if (item.type==='class' && item.actor && (item.system.levels>10 || item.actor.system.details.level+item.system.levels>30)) {
            ui.notifications.warn('EL-UA · оберіть тільки рівні престиж-класу 1–10, до 30-го рівня персонажа включно.');
            return false;
        }
        if (item.flags?.[MODULE_ID]?.epic || !item.flags.plutonium.hash) return;
        if (item.type==='spell') patchSpell(item);
        if (item.type==='feat') patchResource(item);
        if (item.type==='class') item.updateSource({['flags.'+MODULE_ID+'.epic']:{base:20}});
    });
    Hooks.on('preUpdateItem',(item,changes)=>{
        if (item.type!=='class'||!epicItem(item)||changes.system?.levels==null) return;
        if (changes.system.levels<1||changes.system.levels>10) {
            ui.notifications.warn('EL-UA · допустимі рівні престиж-класу 1–10. Для розвитку понад 20 увімкніть Epic Legacy у налаштуваннях Fantik Automations.');
            return false;
        }
    });
}
