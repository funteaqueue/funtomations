import {MODULE_ID} from '../framework/constants.js';
import {pack,loadRecord,lookup,cleanMarkup} from './import.js';
let translate; // Load the UI dictionary only when building an NPC translation.

const flag='flags.'+MODULE_ID+'.monsterLocale';
const busy=new WeakMap();
const sections=['trait','action','bonus','reaction','legendary','mythic','variant','spellcasting','lairActions','regionalEffects'];
const sourceOf=doc=>doc?._source??doc;
const get=(doc,path)=>path.split('.').reduce((x,k)=>x?.[k],sourceOf(doc));
const nameKey=s=>String(s??'').trim().toLowerCase().replace(/\s+/g,' ');
const plain=s=>Renderer.stripTags(s).trim();
const readName=s=>{try{return decodeURIComponent(s.split('_')[0]);}catch{return '';}};
const itemFields=new Set(['name','system.description.value','system.materials.value']);
const actorFields=new Set(['name','prototypeToken.name','system.details.alignment','system.details.type.subtype',
    'system.details.type.custom','system.traits.languages.custom','system.attributes.senses.special']);
const safeField=(path,item)=>item?itemFields.has(path)||/^system\.activities\.[A-Za-z0-9]{16}\.name$/.test(path):actorFields.has(path);

export function monsterRef(doc){
    if(doc?.documentName!=='Actor'||doc.type!=='npc')return;
    const ref=lookup(doc.flags?.plutonium);
    if(ref?.page==='bestiary')return ref.hash;
}
function editable(doc){
    return doc?.isOwner&&(!doc.pack||!game.packs.get(doc.pack)?.locked);
}
function saved(doc,hash){
    const state=get(doc,flag);
    return state?.hash===hash&&Array.isArray(state.fields)?state:null;
}

// Store only the other language's changed text fields. Swapping takes a fresh
// snapshot, so edits in either language survive the next round trip.
export function swapFields(doc,hash,lang,initial={},item=false,fresh=false){
    const prior=saved(doc,hash);
    const prev=fresh?null:prior;
    if(prev?.lang===lang)return;
    const legacy=!prev&&!fresh&&doc.flags?.['1d20-ua-plutonium']?.original;
    const update={},fields=[],rollback={};
    for(const [path,value] of prev?.fields??Object.entries(initial)){
        if(typeof path!=='string'||!safeField(path,item)||typeof value!=='string')continue;
        const current=get(doc,path);
        if(typeof current!=='string')continue;
        // An earlier importer may already have written a translation before this hook.
        const original=path==='name'?legacy?.name:path==='system.description.value'?legacy?.description:null;
        const other=typeof original==='string'?original:current;
        if(!prev&&other===value&&current===value)continue;
        fields.push([path,other]);
        update[path]=value;
        rollback[path]=current;
    }
    if(!fields.length&&item)return;
    update[flag]={hash,lang,fields};
    if(prior)rollback[flag]=prior;
    else rollback['flags.'+MODULE_ID+'.-=monsterLocale']=null;
    if(item&&update.name&&!get(doc,'flags.'+MODULE_ID+'.critfail.nameEn')){
        update['flags.'+MODULE_ID+'.critfail.nameEn']=doc.flags?.['1d20-ua-plutonium']?.nameEn??doc.name;
        rollback['flags.'+MODULE_ID+'.critfail.-=nameEn']=null;
    }
    return {update,rollback};
}

function body(entries,spellcasting=false){
    const data=spellcasting?entries:{type:'entries',entries};
    const html=Renderer.get().render(data,spellcasting?2:0);
    const template=document.createElement('template');
    template.innerHTML=cleanMarkup(html);
    const walker=document.createTreeWalker(template.content,NodeFilter.SHOW_TEXT);
    for(let node; (node=walker.nextNode()); ){
        const text=node.data.trim();
        if(!text||text.includes('[[')||text.includes('@UUID['))continue;
        const local=translate(text,'monster');
        if(local!==text)node.data=node.data.replace(text,()=>local);
    }
    return template.innerHTML;
}
function actorText(actor,hash,entity,record,details){
    const fields={};
    const original=entity?.name??readName(hash);
    // Respect names a GM explicitly chose during customization.
    if([original,readName(hash)].some(n=>nameKey(actor.name)===nameKey(n))){
        fields.name=record.name;
        if(!actor.isToken&&nameKey(get(actor,'prototypeToken.name'))===nameKey(actor.name))fields['prototypeToken.name']=record.name;
    }
    for(const path of actorFields){
        if(!path.startsWith('system.'))continue;
        const text=get(actor,path);
        if(!text||typeof text!=='string')continue;
        fields[path]=text.split('; ').map(part=>{
            if(path.endsWith('languages.custom')){
                const index=entity?.languages?.findIndex(x=>nameKey(x)===nameKey(part));
                if(typeof details.languages?.[index]==='string')return details.languages[index];
            }
            if(/^any alignment$/i.test(part))return 'Будь-який світогляд';
            const title=part.charAt(0).toUpperCase()+part.slice(1);
            const translated=translate(title,'monster');
            return translated===title?part:translated;
        }).join('; ');
    }
    return fields;
}

// Plutonium uses monsterAction, monsterTrait, etc., with a four-part hash.
// Never infer the feature from its position among the actor's items.
export function featureFor(item,entity,details){
    const pl=item.flags?.plutonium;
    const section=sections.find(key=>'monster'+key[0].toUpperCase()+key.slice(1)===pl?.page);
    if(!section||!Array.isArray(entity?.[section])||!Array.isArray(details[section]))return;
    const [,parent,src]=String(pl.hash??'').split('_');
    if(src&&entity.source&&nameKey(src)!==nameKey(entity.source))return;
    if(parent&&entity.name&&nameKey(readName(parent))!==nameKey(entity.name))return;
    let name=nameKey(readName(pl.hash??'')||item.name);
    const split=section==='action'&&name.match(/ \((melee|ranged)\)$/);
    if(split)name=name.slice(0,-split[0].length);
    const matches=entity[section].map((e,i)=>nameKey(plain(e.name??''))===name?i:-1).filter(i=>i!==-1);
    if(matches.length!==1)return;
    const local=details[section][matches[0]];
    if(!local)return;
    return {section,local:split?splitAttack(local,split[1]):local};
}

function splitAttack(local,kind){
    const entries=structuredClone(local.entries??[]);
    const melee=kind==='melee';
    if(typeof entries[0]==='string')entries[0]=entries[0]
        .replace(/\{@(atk|atkr) (m[ws]?),(r[ws]?)\}/,(_,tag,m,r)=>'{@'+tag+' '+(melee?m:r)+'}')
        .replace(/(досяжність [\d/]+ (?:футів|фт\.|ф\.)) або (дальність [\d/]+ (?:футів|фт\.|ф\.))/i,melee?'$1':'$2');
    return {...local,entries,name:local.name+(melee?' (ближня атака)':' (дальня атака)')};
}

function headerText(item,entity,details){
    // Plutonium synthesizes these resource items without a monsterFeature hash.
    const legendary=item.name==='Legendary Actions';
    if(!legendary&&item.name!=='Mythic Actions')return {};
    const kind=legendary?'legendary':'mythic';
    if(!entity?.[kind]?.length||item.system?.type?.value!=='monster')return {};
    const entries=details[kind+'Header']??(legendary?Renderer.monster.getLegendaryActionIntroEntry(entity).entries:null);
    return {name:legendary?'Легендарні дії':'Міфічні дії',...(entries?{'system.description.value':body(entries)}:{})};
}

// Retain Plutonium's existing embedded spell/action UUIDs. Only change link captions.
function retainLinks(item,fields,items){
    const key='system.description.value';
    if(!fields[key])return;
    const source=get(item,key)??'';
    const links=[];
    for(const [,uuid,childId] of source.matchAll(/@UUID\[([^\]\s]*?Item\.([a-zA-Z0-9]{16}))\](?:\{[^}]*\})?/g)){
        const name=items.get(childId)?.name;
        if(!/^[a-zA-Z0-9._-]+$/.test(uuid)||!name||/[{}\[\]<>]/.test(name)||fields[key].includes('@UUID['+uuid+']'))continue;
        const link='@UUID['+uuid+']{'+name+'}';
        if(fields[key].includes('>'+name+'<'))fields[key]=fields[key].replace('>'+name+'<',()=>'>'+link+'<');
        else links.push(link);
    }
    if(links.length)fields[key]+='<p>'+[...new Set(links)].join(', ')+'</p>';
}

function featureText(item,entity,details){
    const match=featureFor(item,entity,details);
    if(!match)return headerText(item,entity,details);
    const {section,local}=match;
    const fields={};
    if(local.name)fields.name=plain(local.name).replace(/\(Recharge (\d[–—\d-]*)\)/g,'(перезарядка $1)');
    if(section==='spellcasting')fields['system.description.value']=body(local,true);
    else if(local.entries?.length)fields['system.description.value']=body(local.entries);
    return fields;
}
function ordinaryText(item,local){
    if(!local)return {};
    const fields={name:local.name};
    if(local.entries?.length)fields['system.description.value']=body([...local.entries,...(local.higher??[])]);
    const material=local.material?.text??local.material;
    if(item.type==='spell'&&typeof material==='string')fields['system.materials.value']=material;
    return fields;
}

async function translations(actor,hash,entity){
    translate??=(await import('./interface.js')).translate;
    const record=(await pack('bestiary'))[hash];
    if(!record?.name)throw Error('У бестіарії critfail.art немає цього монстра.');
    const details=record.details?(await pack(record.details))[hash]:{};
    if(!details)throw Error('Не вдалося отримати переклад здібностей монстра.');
    entity??=await DataLoader.pCacheAndGetHash('bestiary.html',hash);
    if(!entity&&record.details)throw Error('Не вдалося знайти оригінал монстра в Plutonium.');
    const items=new Map();
    await Promise.all(Array.from(actor.items,async item=>{
        const ref=lookup(item.flags?.plutonium);
        const data=ref&&['spells','items','feats','optionalfeatures'].includes(ref.page)
            ?ordinaryText(item,await loadRecord(ref))
            :featureText(item,entity,details);
        if(!data.name)return;
        for(const [id,act] of Object.entries(sourceOf(item).system?.activities??{})){
            if(!act.name)continue;
            const text=act.name===item.name?data.name:translate(act.name,'monster');
            if(text!==act.name)data['system.activities.'+id+'.name']=text;
        }
        items.set(item.id,data);
    }));
    for(const item of actor.items)if(items.has(item.id))retainLinks(item,items.get(item.id),items);
    return {actor:actorText(actor,hash,entity,record,details),items};
}

async function change(actor,hash,lang,entity,fresh){
    const prev=fresh?null:saved(actor,hash);
    if(prev?.lang===lang||(!prev&&lang!=='uk'))return false;
    const local=prev?null:await translations(actor,hash,entity);
    if(!editable(actor)||monsterRef(actor)!==hash)return false;
    const target=swapFields(actor,hash,lang,local?.actor,false,fresh);
    if(!target)return false;
    const updates=[],rollback=[];
    for(const item of actor.items){
        const next=swapFields(item,hash,lang,local?.items.get(item.id),true,fresh);
        if(!next)continue;
        updates.push({_id:item.id,...next.update});
        rollback.push({_id:item.id,...next.rollback});
    }
    if(!updates.length&&!target.update[flag].fields.length&&!prev)throw Error('Для цієї картки немає перекладених полів.');
    if(updates.length)await actor.updateEmbeddedDocuments('Item',updates,{render:false});
    try{await actor.update(target.update);}
    catch(error){
        if(rollback.length)await actor.updateEmbeddedDocuments('Item',rollback);
        throw error;
    }
    return true;
}
export function setMonsterLanguage(actor,lang,entity,fresh=false){
    const hash=monsterRef(actor);
    if(!hash||!editable(actor)||!['uk','en'].includes(lang))return Promise.resolve(false);
    if(busy.has(actor))return busy.get(actor);
    const job=change(actor,hash,lang,entity,fresh).finally(()=>busy.delete(actor));
    busy.set(actor,job);
    return job;
}
function report(error){
    console.warn(MODULE_ID,'Plutonium monster translation',error);
    ui.notifications.warn('Не вдалося перемкнути мову монстра. '+error.message);
}
export function monsterControls(app,controls){
    const actor=app.document??app.actor;
    const hash=monsterRef(actor);
    if(!hash||!editable(actor))return;
    const action='fantikMonsterLanguage';
    const old=controls.findIndex(c=>c.action==='1d20-ua-plutonium-all'||c.action===action);
    const lang=saved(actor,hash)?.lang==='uk'?'en':'uk';
    const button={action,icon:'fa-solid fa-language',
        label:lang==='uk'?'Перекласти українською (UA)':'Повернути оригінал (EN)',
        onClick:()=>setMonsterLanguage(actor,lang).catch(report)};
    if(old===-1)controls.push(button);
    else controls.splice(old,1,button);
}
export function monsterImported(summary,lang){
    if(!summary?.imported?.some(r=>r.document?.documentName==='Actor'))return;
    if(game.settings.get(MODULE_ID,'critfailMode')==='off')return;
    const status=summary?.status?.description;
    if(status&&!['taskExitComplete','taskExitCompleteOverwrite','taskExitCompleteOverwriteDuplicate'].includes(status))return;
    return Promise.all((summary?.imported??[]).map(result=>{
        const actor=result.document;
        if(!monsterRef(actor)||actor.isToken||result.embeddedDocument||result.isExisting&&!status)return;
        if(!actor.pack&&game.actors.get(actor.id)!==actor)return;
        const fresh=status==='taskExitCompleteOverwrite'||status==='taskExitCompleteOverwriteDuplicate';
        // A real overwrite replaces the source items. Never restore snapshots from the previous import.
        if(lang==='en'&&fresh&&editable(actor)&&get(actor,flag))
            return actor.update({['flags.'+MODULE_ID+'.-=monsterLocale']:null}).catch(report);
        if(lang==='uk')return setMonsterLanguage(actor,lang,summary.entity,fresh).catch(report);
    }));
}
