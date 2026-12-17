import {BASE,epicUrl,ensureEpic,syncSource} from './source.js';
export {epicUrl};
import {subclasses} from './spells.js';
import {MODULE_ID} from '../framework/constants.js';
import {registerEpic,SOURCE} from './epic.js';

const pages=new Set(['spells','classes','items','feats','optionalfeatures','backgrounds','races','bestiary','rewards','charcreationoptions']);
// Plutonium 3.20 uses ListItem.getId() instead of 3.19's ix. The ID
// addresses the unfiltered data array, including index zero.
export function listIndex(item) {
    return item.getId?.() ?? item.ix;
}

// Lists only need names. A direct import skips the name index altogether.
const splitPages=new Set(['items','spells']);
const chunkPattern=/^(?:items|spells)part[a-p]{16}$/;
const chunks=new Map();
const maxChunks=12;
function touch(key,value){
    chunks.delete(key);
    chunks.set(key,value);
    if(chunks.size>maxChunks)chunks.delete(chunks.keys().next().value);
    return value;
}
export function listPack(page){
    return pack(splitPages.has(page)?page+'names':page);
}
function partName(ranges,hash){
    if(!ranges)return;
    const key=hash.slice(hash.lastIndexOf('_')+1)+'|'+hash;
    const name=ranges.find(([end])=>end>=key)?.[1];
    return chunkPattern.test(name)?name:undefined;
}
function cachedRecord({page,hash}){
    const full=loaded.get(page);
    if(full)return full[hash];
    const part=partName(loaded.get(page+'map'),hash);
    if(part&&chunks.has(part))return touch(part,chunks.get(part))[hash];
}
export async function loadRecord({page,hash}){
    if(!splitPages.has(page)||loaded.has(page))return (await pack(page))[hash];
    const part=partName(await pack(page+'map'),hash);
    return part?(await pack(part))[hash]:undefined;
}

const loaded=new Map(),pending=new Map();
export async function pack(page) {
    const chunk=chunkPattern.test(page);
    if(chunk&&chunks.has(page))return touch(page,chunks.get(page));
    if (!chunk&&!pages.has(page)&&page!=='links'&&!/^(?:items|spells)(?:names|map)$/.test(page)&&!/^monster[a-p]{16}$/.test(page)) throw Error('Невідомий розділ');
    if (loaded.has(page)) return loaded.get(page);
    if (!pending.has(page)) pending.set(page,(async()=>{
        const response=await fetch(BASE+page+'.json',{credentials:'omit',signal:AbortSignal.timeout(30000)});
        if (!response.ok) throw Error('critfail.art HTTP '+response.status);
        const json=await response.json();
        if(chunk)return touch(page,json);
        loaded.set(page,json);
        return json;
    })().finally(()=>pending.delete(page)));
    return pending.get(page);
}

export function lookup(flags) {
    if (!flags?.hash||!flags.page||!flags.source||[SOURCE,'EpicLegacyCoreUK','EpicLegacyCore'].includes(flags.source)) return;
    if (typeof flags.hash!=='string'||typeof flags.page!=='string'||/%(?![0-9a-f]{2})/i.test(flags.hash)) return;
    try {decodeURIComponent(flags.hash);} catch {return;}
    const page=flags.page.replace(/\.html$/,'');
    const hash=flags.hash.toLowerCase();
    if (['classFeature','subclassFeature'].includes(page)){
        const a=hash.split('_').map(decodeURIComponent);
        const [name,cls,cs,sub,ss,level,src]=a;
        const id=page==='classFeature' ? [page,name,ss,cls,cs,'','',sub] : [page,name,src,cls,cs,sub,ss,level];
        return {page:'classes',hash:id.join('|').toLowerCase()};
    }
    if (page==='classes'&&hash.includes(',state:sub_')){
        const [cls,cs]=hash.split(',')[0].split('_').map(decodeURIComponent);
        const state=hash.match(/,state:sub_(.+?)_([^_=]+)=/);
        if (!state) return;
        return {page,hash:['subclass',decodeURIComponent(state[1]),state[2],cls,cs,'','',''].join('|')};
    }
    if (pages.has(page)) return {page,hash:hash.split(',')[0]};
}

export function render(entries) {
    return cleanMarkup(Renderer.get().render({type:'entries',entries}));
}

// Compact previews use Plutonium's stylesheet. Stored descriptions remain Foundry markup.
const previewClasses=new Set(['ve-w-100','ve-muted','ve-no-wrap','ve-tbl-divider','ve-rd-item__type-rarity-attunement',
    've-roller','ve-clickable','entry-title-inner','ve-help-subtle','ve-help','ve-help--hover','ve-no-select','ve-print__hidden',
    've-tbl-border','ve-tbl-border--small','ve-table-layout-fixed','ve-summary-noback','ve-small-caps','ve-relative',
    've-hr-2','stripe-odd-table','stripe-even-table','w100','ve-grow','ve-min-w-25','ve-lst-is-exporting-image__no-wrap',
    've-lst-is-exporting-image__hidden']);
function isPreviewClass(c){
    return previewClasses.has(c)||/^ve-(?:stats|flex|split|text|rd__|source__|source-marker|[mp][trblxy]?-|col-|bold|italic)/.test(c);
}

export function cleanMarkup(html,{statBlock=false}={}) {
    const template=document.createElement('template');
    template.innerHTML=html;
    for (const el of template.content.querySelectorAll('script,iframe,object,embed,style,form,img,svg,link,meta')) el.remove();
    if(!statBlock)for(const el of template.content.querySelectorAll('.ve-rd__h-toggle'))el.remove();
    for (const el of template.content.querySelectorAll('*')) {
        const packed=el.getAttribute('data-packed-dice');
        if (packed && !statBlock) {
            try {
                const dice=JSON.parse(packed);
                const formula=dice.prompt?dice.displayText:dice.toRoll;
                if (typeof formula==='string'&&/^[0-9d+\-*/ ().]+$/i.test(formula)) {
                    el.replaceWith(document.createTextNode('[[/r '+formula+']]{'+el.textContent+'}'));
                    continue;
                }
            } catch { /* keep visible text */ }
        }
        for (const a of [...el.attributes]) {
            if (['rowspan','colspan'].includes(a.name)) continue;
            if (statBlock && a.name==='data-rd-h-toggle-button' && a.value==='true' && el.matches('span.ve-rd__h-toggle')) continue;
            if (statBlock && a.name==='class') {
                const layout=a.value.split(/\s+/).filter(isPreviewClass);
                if(layout.length){el.className=layout.join(' ');continue;}
            }
            if (a.name==='href'&&el.tagName==='A'&&/^https:\/\//i.test(a.value)) continue;
            el.removeAttribute(a.name);
        }
    }
    return template.innerHTML;
}

// The classes pack stores names and individual features. Translate only
// identifiable sections; leave Plutonium's progression table, images and
// system-specific advice in the document.
function classDescription(doc,ref,dict,original){
    const sub=doc.type==='subclass';
    const [,subName,subSource,parent,parentSource]=ref.hash.split('|');
    const [cls,source]=sub?[parent,parentSource]:ref.hash.split('_').map(decodeURIComponent);
    const features=new Map();
    for(const [key,feature] of Object.entries(dict)){
        const [kind,name,src,c,cs,short,ss,level]=key.split('|');
        if(kind!==(sub?'subclassfeature':'classfeature')||c!==cls||cs!==source)continue;
        if(sub&&(short!==subName||ss!==subSource))continue;
        if(!feature.name)continue;
        const group=features.get(name)??[];
        group.push({level,src,feature});
        features.set(name,group);
    }
    const template=document.createElement('template');
    template.innerHTML=original;
    let changed=false;
    for(const title of template.content.querySelectorAll('.entry-title-inner')){
        const heading=title.closest('h1,h2,h3,h4'),block=heading?.parentElement;
        if(!block?.classList.contains('ve-rd__b'))continue;
        const [,level,name]=/^(?:Level (\d+): )?(.+)$/.exec(title.textContent.trim())??[];
        const group=features.get(name?.toLowerCase())?.filter(f=>
            (!level||level===f.level)&&(!block.dataset.source||block.dataset.source.toLowerCase()===f.src));
        if(group?.length!==1)continue;
        const {feature}=group[0];
        title.textContent=(level?'Рівень '+level+': ':'')+feature.name;
        changed=true;
        heading.querySelector('.ve-rd__h-toggle')?.remove();
        if(!feature.entries?.length||block.querySelector('table,img,[data-uuid]'))continue;
        const body=document.createElement('template');
        body.innerHTML=render(feature.entries);
        block.replaceChildren(heading,body.content);
    }
    for(const cell of template.content.querySelectorAll('table .ve-inline-block,table a')){
        const group=features.get(cell.textContent.trim().toLowerCase());
        if(group?.length!==1||cell.children.length)continue;
        cell.textContent=group[0].feature.name;
        changed=true;
    }
    return changed?template.innerHTML:undefined;
}

function changes(doc,data,ref) {
    if (!data) return;
    const updates={};
    if (typeof data.name==='string'&&data.name.trim()) updates.name=data.name;
    const original=doc._source?.system?.description?.value??doc.system?.description?.value??'';
    let html;
    if(doc.documentName==='Item'&&data.entries?.length&&Array.isArray(data.entries)){
        html=render([...data.entries,...(Array.isArray(data.higher)?data.higher:[])]);
    }else if(ref?.page==='classes'&&['class','subclass'].includes(doc.type)&&original.includes('<')){
        html=classDescription(doc,ref,loaded.get('classes'),original);
    }
    if(html){
        // Keep Foundry links produced by Plutonium, including granted features.
        const links=new Set();
        for(const [,uuid] of original.matchAll(/@UUID\[([a-zA-Z0-9._-]+)\]/g)){
            const link='@UUID['+uuid+']';
            if(!html.includes(link))links.add(link);
        }
        updates['system.description.value']=html+(links.size?'<p>'+[...links].join(', ')+'</p>':'');
    }
    const material=data.material?.text??data.material;
    if (doc.type==='spell'&&typeof material==='string') updates['system.materials.value']=material;
    if(updates.name && updates.name!==doc.name){
        for(const [id,activity] of Object.entries(doc._source?.system?.activities??{})){
            if(activity.name===doc.name && /^[a-zA-Z0-9]{16}$/.test(id))
                updates['system.activities.'+id+'.name']=updates.name;
        }
    }
    if (!Object.keys(updates).length) return;
    if (updates.name && !doc.flags?.[MODULE_ID]?.critfail?.nameEn)
        updates['flags.'+MODULE_ID+'.critfail.nameEn']=data.nameEn??doc.flags?.['1d20-ua-plutonium']?.nameEn??doc.name;
    return updates;
}
// The creature importer creates a placeholder actor before building its items.
// Translate those documents together only once Plutonium has finished.
const buildingNPC=new WeakMap();
function isMonsterImport(doc) {
    if(doc.documentName==='Actor')return doc.type==='npc'&&lookup(doc.flags?.plutonium)?.page==='bestiary';
    return doc.parent?.type==='npc'&&buildingNPC.get(doc.parent)>Date.now();
}
const mode=()=>game.settings.get(MODULE_ID,'critfailMode');
const savedTranslation=doc=>doc.flags?.[MODULE_ID]?.critfail?.nameEn;
const pendingItems=new WeakMap();
const completed=new Set(['taskExitComplete','taskExitCompleteOverwrite','taskExitCompleteOverwriteDuplicate']);

function itemLanguage(doc){
    const setting=mode();
    if(setting==='off'||isMonsterImport(doc)||typeof doc.flags?.plutonium?.hash!=='string')return;
    if(setting==='always'||importing.has(doc.flags?.plutonium?.hash?.toLowerCase()))return 'uk';
    return game.settings.get(MODULE_ID,'contentLanguage');
}

function itemRef(doc,lang){
    const flags=doc.flags?.plutonium;
    if(typeof flags?.hash!=='string'||!flags.hash||!flags.page||!flags.source||!lang)return;
    if([SOURCE,'EpicLegacyCoreUK','EpicLegacyCore'].includes(flags.source)){
        const original=flags.source==='EpicLegacyCore'?'en':'uk';
        if(original!==lang)return {epic:true,lang,hash:flags.hash};
        return;
    }
    if(lang!=='uk')return;
    if(flags.page==='raceFeature'||flags.page==='backgroundFeature'){
        const parts=flags.hash.toLowerCase().split('_');
        if(parts.length!==4||parts.some(p=>!p))return;
        const [name,parent,source]=parts;
        try{return {page:flags.page==='raceFeature'?'races':'backgrounds',hash:parent+'_'+source,child:decodeURIComponent(name)};}
        catch{return;}
    }
    const ref=lookup(flags);
    if(!ref||ref.page==='bestiary')return;
    // Plutonium stores the short subclass name in state:sub_, the dictionary uses the full name.
    if(ref.page==='classes'&&ref.hash.startsWith('subclass|')){
        const name=savedTranslation(doc)??doc.flags?.['1d20-ua-plutonium']?.nameEn??doc.name;
        const parts=ref.hash.split('|');
        parts[1]=name.toLowerCase();
        ref.fullHash=parts.join('|');
    }
    return ref;
}

// Plutonium can split a race or background into separate Items. Match
// the feature against its own source before taking its translated counterpart.
async function childFeature(ref){
    const [parent,local]=await Promise.all([
        DataLoader.pCacheAndGetHash(ref.page+'.html',ref.hash),loadRecord(ref)
    ]);
    const list=parent?.entries,entries=local?.entries;
    if(!Array.isArray(list)||!Array.isArray(entries))return;
    // Race normalization can append an extra Languages entry to the translated pack.
    const languageTail=ref.page==='races'&&entries.length===list.length+1&&entries.at(-1)?.name==='Мови';
    if(list.length!==entries.length&&!languageTail)return;
    const key=s=>s?.replace(/^Feature:\s*/i,'').trim().toLowerCase();
    const matches=list.flatMap((e,i)=>key(e?.name)===key(ref.child)?[i]:[]);
    if(matches.length!==1)return;
    const i=matches[0],entry=entries[i];
    if(!entry?.name||entry.type!==list[i].type||!Array.isArray(entry.entries))return;
    return entry;
}

async function itemText(doc,ref){
    if(ref.child)return childFeature(ref);
    if(ref.epic){
        const {warmEpic,translation,label}=await import('./catalog.js');
        await warmEpic();
        const record=translation({flags:doc.flags,preview:true},ref.lang);
        return record&&{...record,name:label(record,ref.lang),nameEn:translation({flags:doc.flags,preview:true},'en')?.name};
    }
    if(ref.fullHash){
        const dict=await pack('classes');
        return dict[ref.fullHash]??dict[ref.hash];
    }
    return loadRecord(ref);
}

function applyItem(doc,ref){
    if(!ref)return;
    const current=pendingItems.get(doc);
    if(current)return current;
    const hash=doc.flags.plutonium.hash;
    const job=itemText(doc,ref).then(async data=>{
        if(!data||doc.flags.plutonium?.hash!==hash||doc.isOwner===false)return;
        const update=changes(doc,data,ref);
        if(!update)return;
        const source=doc._source??doc;
        for(const key of Object.keys(update)){
            if(key.split('.').reduce((obj,k)=>obj?.[k],source)===update[key])delete update[key];
        }
        if(Object.keys(update).length)return (await doc.update(update))??true;
        return true;
    }).finally(()=>pendingItems.delete(doc));
    pendingItems.set(doc,job);
    return job;
}

function failed(error){
    console.warn(MODULE_ID,'critfail.art',error);
    ui.notifications.warn('Не вдалося зберегти переклад Plutonium. '+error.message);
}

function itemControls(app,controls){
    const doc=app.document;
    if(doc?.documentName!=='Item'||!doc.isOwner||doc.pack&&doc.compendium?.locked||
        mode()==='off'||savedTranslation(doc)||!itemRef(doc,'uk'))return;
    controls.push({action:'fantikTranslateItem',icon:'fa-solid fa-language',label:'Перекласти українською · critfail.art',
        onClick:async()=>{
            try{
                if(!await applyItem(doc,itemRef(doc,'uk')))ui.notifications.warn('Для цього запису не знайдено перекладу.');
            }catch(error){failed(error);}
        }});
}

// Only the importing client handles importComplete. A class import to an actor
// may return the actor alone, so handle newly created embedded items as well.
export function registerItemImports(){
    Hooks.on('getHeaderControlsApplicationV2',itemControls);
    Hooks.on('preCreateItem',(doc,data,opts)=>{
        if(!doc.flags?.plutonium||savedTranslation(doc)||doc._source?._stats?.duplicateSource||doc._source?._stats?.compendiumSource)return;
        const lang=itemLanguage(doc);
        const ref=itemRef(doc,lang);
        if(!ref)return;
        // World items are handled by the final Plutonium summary, avoiding
        // unrelated copies, compendium drops and temporary previews.
        if(!doc.parent&&mode()!=='always')return;
        const local=!ref.epic&&!ref.child&&(ref.fullHash?cachedRecord({...ref,hash:ref.fullHash}):cachedRecord(ref));
        if(local){
            try{
                const update=changes(doc,local,ref);
                if(update){doc.updateSource(update);return;}
            }catch(error){console.warn(MODULE_ID,'Plutonium item preview',error);}
        }
        // A single create operation can contain many different Items.
        (opts.fantikImportLanguages??={})[doc.flags.plutonium.hash]=lang;
    });
    Hooks.on('createItem',(doc,opts,user)=>{
        if(user!==game.user.id||!doc.isOwner||savedTranslation(doc)||isMonsterImport(doc))return;
        const lang=opts.fantikImportLanguages?.[doc.flags?.plutonium?.hash];
        if(!lang||mode()==='off')return;
        return applyItem(doc,itemRef(doc,lang))?.catch(failed);
    });
    Hooks.on('srd5e.importComplete',summary=>{
        const status=summary?.status?.description;
        if(!completed.has(status))return;
        const overwrite=status!=='taskExitComplete';
        const jobs=[];
        for(const result of summary.imported??[]){
            const doc=result.embeddedDocument??result.document;
            if(doc?.documentName!=='Item'||!doc.isOwner||!doc.flags?.plutonium)continue;
            if(!overwrite&&(result.isExisting||savedTranslation(doc)))continue;
            if(!doc.pack&&!doc.parent&&game.items.get(doc.id)!==doc)continue;
            if(doc.parent&&doc.parent.items?.get(doc.id)!==doc)continue;
            const ref=itemRef(doc,itemLanguage(doc));
            if(ref)jobs.push(applyItem(doc,ref).catch(failed));
        }
        return Promise.all(jobs);
    });
}

export function registerCritfail(){
    registerEpic();
    game.settings.register(MODULE_ID,'critfailMode',{
        name:'Plutonium · переклад critfail.art',
        hint:'UA зберігає перекладені назви й описи під час імпорту. EN залишає оригінал. Вставлення посилань critfail.art імпортує українською.',
        scope:'client',config:true,type:String,default:'links',
        choices:{off:'Вимкнено',links:'За мовою імпортера та посиланнями critfail.art',always:'Завжди українською'}
    });
    if (!game.modules.get('plutonium')?.active) return;
    Hooks.on('preUpdateActor',(actor,change)=>{
        if(actor.type!=='npc')return;
        if(change.flags?.plutonium?.page==='bestiary.html'||actor.flags?.plutonium?.isImporterTempActor)
            buildingNPC.set(actor,Date.now()+120_000);
    });
    Hooks.on('srd5e.importComplete',summary=>{
        for(const {document} of summary?.imported??[])if(document?.documentName==='Actor')buildingNPC.delete(document);
    });
    registerItemImports();
}

function featureRef(input,prop) {
    const ref=typeof input==='string'?{[prop]:input}:{...input};
    const raw=ref[prop];
    const data=prop==='classFeature'?DataUtil.class.unpackUidClassFeature(raw):DataUtil.class.unpackUidSubclassFeature(raw);
    const {name,level,source,className,subclassShortName}=data;
    const hash=UrlUtil.URL_TO_HASH_BUILDER[prop](data);
    return DataLoader.pCacheAndGet(prop,source,hash,{isCopy:true,isRequired:true}).then(entity=>({
        ...ref,name,level,source,hash,__prop:prop,
        linkedEntityInfos:[{type:prop,entity,page:prop,source,hash,className,subclassShortName}]
    }));
}

const importing=new Map();
export async function importEntry(importer,entity,opts,local) {
    const keys=[];
    if(local && mode()==='links' && entity.source!==SOURCE) {
        for (const f of [...(entity.classFeatures??[]),...(entity.subclasses??[]).flatMap(s=>s.subclassFeatures)]) {
            if (f?.hash) keys.push(f.hash.toLowerCase());
        }
        for(const key of keys) importing.set(key,(importing.get(key)??0)+1);
    }
    try {return await importer.pImportEntry(entity,opts);}
    finally {
        for (const key of keys) {
            const n=importing.get(key)-1;
            if(n) importing.set(key,n);
            else importing.delete(key);
        }
    }
}

async function primeClass(cls,sub) {
    const out=structuredClone(cls);
    out.classFeatures=await Promise.all(out.classFeatures.map(x=>featureRef(x,'classFeature')));
    out.subclasses=[];
    if (sub) {
        const copy=structuredClone(sub);
        copy.subclassFeatures=await Promise.all(copy.subclassFeatures.map(x=>featureRef(x,'subclassFeature')));
        out.subclasses.push(copy);
    }
    return out;
}

export async function resolveLink(page,hash,fragment=hash){
    const section=page.replace(/\.html$/,'');
    if (!pages.has(section)) return;
    hash=hash.toLowerCase();
    const subKey=fragment.toLowerCase().match(/(?:state:|~)(sub_[^=,~]+)=b1/)?.[1];
    const subHash=subKey ? hash+',state:'+subKey+'=b1' : null;
    if (hash.endsWith('_epiclegacycore')){
        const link=(await pack('links'))[hash];
        if (!link||section!==({class:'classes',spell:'spells',feat:'feats',optionalfeature:'optionalfeatures'})[link.type]) return;
        await ensureEpic();
        const brew=await BrewUtil2.pGetBrewProcessed();
        const raw=brew[link.type].find(x=>x.source===SOURCE&&x.name===link.name);
        if (!raw) return;
        const out=structuredClone(raw);
        if (link.type==='class') {
            const sub=subHash && brew.subclass.find(x=>x.source===SOURCE&&x.className===out.name&&x.name===subclasses[subHash]);
            if (subHash&&!sub) throw Error('Невідомий підклас EL-UA');
            return primeClass(out,sub);
        }
        return out;
    }
    const [entity]=await Promise.all([DataLoader.pCacheAndGetHash(page,hash),loadRecord({page:section,hash})]);
    if (entity && section==='classes') {
        const cls=await DataLoader.pCacheAndGet('raw_class',entity.source,hash,{isCopy:true,isRequired:true});
        const sub=subHash && await DataLoader.pCacheAndGet('raw_subclass',subKey.split('_').at(-1),subHash,{isCopy:true,isRequired:true});
        return primeClass(cls,sub);
    }
    return entity;
}

export const critfail={syncSource,epicUrl,ensureEpic,resolveLink,pack,mode,importEntry,apply:async doc=>{
    const ref=lookup(doc.flags?.plutonium);
    if(ref?.page==='bestiary'&&doc.type==='npc'){
        const {setMonsterLanguage}=await import('./monster.js');
        return setMonsterLanguage(doc,'uk');
    }
    return applyItem(doc,itemRef(doc,'uk'));
}};
