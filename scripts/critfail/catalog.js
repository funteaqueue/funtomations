import {render,cleanMarkup} from './import.js';
import {epicUrl} from './source.js';

export const epicSources=new Set(['FantikEL','EpicLegacyCore','EpicLegacyCoreUK']);
const englishURL='https://critfail.art/homebrew/EpicLegacyCore.json';
const fields=['class','subclass','classFeature','subclassFeature','spell','feat','optionalfeature'];
const key=(page,hash)=>page+'|'+hash.toLowerCase();
let catalog;
let loading;

function featureList(book,kind,cls) {
    const sub=kind==='subclass';
    return book[kind+'Feature'].filter(f=>f.className===(sub?cls.className:cls.name)
        && (!sub||f.subclassShortName===cls.shortName)).map(f=>({
            type:'entries',name:(f.level<21?f.level+20:f.level)+' · '+f.name,entries:f.entries
        }));
}

function entry(book,kind,e) {
    const r={kind,raw:e,name:e.name,material:e.components?.m,entries:e.entries,higher:e.entriesHigherLevel};
    if (kind==='class'||kind==='subclass') r.entries=featureList(book,kind,e);
    if (kind==='spell'&&e.level>9) r.tier=e.level-9;
    return r;
}

export function indexEpic(uk,en,builders) {
    const result=new Map(),labels=new Map();
    for(const kind of fields) {
        const page=({class:'classes.html',subclass:'classes.html',spell:'spells.html',
            feat:'feats.html',optionalfeature:'optionalfeatures.html'})[kind]??kind;
        if (!uk[kind]?.length||uk[kind].length!==en[kind]?.length) throw Error('Epic Legacy '+kind);
        const hash=builders[kind];
        for (const [i,x] of uk[kind].entries()) {
            const y=en[kind][i];
            if (x.page!==y.page || (kind.endsWith('Feature')&&x.level+20!==y.level)
                || (kind==='spell'&&x.level!==y.level)) throw Error('Unmatched Epic Legacy '+kind+' '+i);
            const pair={uk:entry(uk,kind,x),en:entry(en,kind,y)};
            const old={...x,source:'EpicLegacyCoreUK'};
            if (old.classSource) old.classSource=old.source;
            if (old.subclassSource) old.subclassSource=old.source;
            if (kind.endsWith('Feature')) old.level+=20;
            for(const record of [x,y,old]) result.set(key(page,hash(record)),pair);
            // Ambiguous labels must never pick another class's feature.
            for(const label of [x.name,y.name]) {
                const prev=labels.get(label);
                labels.set(label,prev===null||prev&&(prev.en.name!==y.name||prev.uk.name!==x.name)?null:pair);
            }
        }
    }
    return {result,labels};
}
async function read(url) {
    const r=await fetch(url,{credentials:'omit',signal:AbortSignal.timeout(30000)});
    if(!r.ok) throw Error('HTTP '+r.status);
    return r.json();
}
export async function warmEpic(){
    if(catalog) return catalog;
    loading??=Promise.all([read(epicUrl),read(englishURL)])
        .then(([uk,en])=>catalog=indexEpic(uk,en,UrlUtil.URL_TO_HASH_BUILDER))
        .finally(()=>{loading=null;});
    return loading;
}

export function epicRow(name,lang) {return catalog?.labels.get(name)?.[lang];}
export function canRead(doc) {
    if(!epicSources.has(doc?.flags?.plutonium?.source)) return false;
    if(typeof doc?.flags?.plutonium?.hash!=='string'||!doc.flags.plutonium.hash||!doc.flags.plutonium.page) return false;
    if(game.user.isGM || doc.preview===true) return true;
    if (doc.system?.identified===false || doc.visible===false) return false;
    return doc.testUserPermission?.(game.user,'OBSERVER')??false;
}

export function translation(doc,lang) {
    if (!canRead(doc)) return;
    const pl=doc.flags.plutonium;
    return catalog?.result.get(key(pl.page,pl.hash))?.[lang];
}

const rendered=new WeakMap();
export function description(record) {
    if(!record?.entries?.length||!Array.isArray(record.entries)) return;
    if(!rendered.has(record)) {
        const entries=[...record.entries,...(Array.isArray(record.higher)?record.higher:[])];
        rendered.set(record,render(entries));
    }
    return rendered.get(record);
}
export function label(record,lang) {
    if (typeof record?.name!=='string'||!record.name.trim()) return;
    return record.name+(record.tier?' · '+(lang==='uk'?'Епічне коло ':'T')+record.tier:'');
}

const monsterFields=new Set(['languages','senses','trait','action','bonus','reaction','legendary','mythic',
    'spellcasting','variant','reactionHeader','mythicHeader','legendaryHeader','reactionNote','sizeNote',
    'actionNote','resist','immune','lairActions','regionalEffects','mythicEncounter']);
// Plutonium stores prompts and modifiers separately from the visible label
// (e.g. Fireball shows 1d6 but rolls 8d6 plus a slot-dependent bonus).
// Only reuse rolls from the native preview, in order for repeated labels.
export function bindPreviewRolls(box,original){
    const rolls=new Map();
    for(const el of original.querySelectorAll('.render-roller[data-packed-dice]')){
        const label=el.textContent.trim();
        if(!label)continue;
        try{
            const data=JSON.parse(el.dataset.packedDice);
            if(typeof data?.toRoll!=='string')continue;
            if(!rolls.has(label))rolls.set(label,[]);
            rolls.get(label).push(el);
        }catch{ /* malformed rolls remain plain text */ }
    }
    for(const el of box.querySelectorAll('.ve-roller')){
        const native=rolls.get(el.textContent.trim())?.shift();
        if(!native)continue;
        el.dataset.packedDice=native.dataset.packedDice;
        if(native.dataset.rollName)el.dataset.rollName=native.dataset.rollName;
        el.classList.add('render-roller');
    }
}

export function featureBody(record,depth){
    if(!record.entries?.length)return;
    const block=Renderer.get().render({type:'entries',entries:structuredClone(record.entries)},depth);
    return cleanMarkup(block,{statBlock:true});
}

function classData(record,lang,getPair){
    const sub=record.kind==='subclass', field=sub?'subclassFeatures':'classFeatures';
    const data={...record.raw,name:record.name};
    delete data._displayName;
    // Class previews receive resolved features. Keep the native structure and
    // translate each feature independently, retaining any missing translations.
    if(!record.standard)data[field]=record.entries;
    else {
        const kind=sub?'subclassFeature':'classFeature';
        data[field]=(data[field]??[]).flat().map(f=>{
            const raw=f?.linkedEntityInfos?.find(i=>i.entity?.__prop===kind)?.entity??f;
            if(!raw?.name)return null;
            const local=getPair(raw,kind)?.[lang];
            if(!local)return raw;
            const translated={...raw,name:local.name,entries:local.entries??raw.entries};
            delete translated._displayName;
            return translated;
        });
        if(data[field].includes(null))return;
    }
    return structuredClone(data);
}

const previews=new WeakMap();
export function previewHTML(record,lang,getPair) {
    if(!record)return;
    const monster=record.kind==='monster';
    const cls=record.kind==='class'||record.kind==='subclass';
    const feature=record.kind==='classFeature'||record.kind==='subclassFeature';
    if(record.standard && !monster && !cls && !record.entries?.length)return;
    if(monster && record.details && !record.sections)return;
    if(previews.has(record)) return previews.get(record);
    let html;
    const compact=['spell','feat','optionalfeature','item','race','background','charoption','monster','reward'];
    if(cls||feature||compact.includes(record.kind)) {
        try {
            const data=cls?classData(record,lang,getPair):structuredClone(record.raw);
            if(!data)return;
            if(monster) {
                data.name=record.name;
                delete data._displayName;
                // Only project translated sections onto a copy. Preserve raw rolls, IDs and importer state.
                for(const [key,value] of Object.entries(record.sections??{})){
                    if(!monsterFields.has(key)||data[key]==null)continue;
                    // Editions can differ. Never invent extra actions, or drop an untranslated one.
                    if(Array.isArray(value)&&Array.isArray(data[key])){
                        const n=Math.min(data[key].length,value.length);
                        data[key].splice(0,n,...structuredClone(value.slice(0,n)));
                    }else data[key]=structuredClone(value);
                }
            } else if(record.standard && !cls) {
                data.name=record.name;
                delete data._displayName;
                // Plutonium caches the rendered feat entries on the source object.
                delete data._fullEntries;
                data.entries=structuredClone(record.entries);
                if(record.kind==='item' && data.baseItem){
                    const note=data.entries.findIndex(e=>typeof e==='string' && e.startsWith('{@note {@item ') && e.includes('|Базовий предмет}'));
                    if(note>0)data.entries.unshift(...data.entries.splice(note,1));
                }
                if(record.higher) data.entriesHigherLevel=structuredClone(record.higher);
                if(record.material && data.components) data.components.m=record.material;
            } else if(!record.standard)data.source='FantikEL';
            if (data.category==='ELEN') data.category='Epic';
            const rows=feature?Renderer.hover.getGenericCompactRenderedString(data)
                :Renderer[record.kind].getCompactRenderedString(data,{isStatic:true});
            let table='<table class="ve-w-100 ve-stats">'+rows+'</table>';
            if(monster){
                const block=document.createElement('template');
                block.innerHTML=table;
                const walker=document.createTreeWalker(block.content,NodeFilter.SHOW_TEXT);
                for(let node; (node=walker.nextNode()); ){
                    if(node.data.trim()===record.raw.name)node.data=node.data.replace(record.raw.name,()=>record.name);
                }
                table=block.innerHTML;
            }
            html=cleanMarkup(table,{statBlock:true});
            if(record.kind==='feat' && lang==='uk') {
                html=html.replace(/(?:Епічна риса|EL) Feat\b/,'Епічна риса')
                    .replace(/\(Prerequisites?: Level (\d+)\+/, '(Передумови: $1-й рівень або вище');
            }
            if(record.tier) html=html.replace(/Level 1[012]\b/,(lang==='en'?'Tier ':'Епічне коло ')+record.tier);
        } catch (error) {console.warn('Plutonium preview',error);}
    }
    if(!html)return;
    previews.set(record,html);
    return html;
}
