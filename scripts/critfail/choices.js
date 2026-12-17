import {description} from './catalog.js';
import {MODULE_ID} from '../framework/constants.js';
import {SOURCE,epicName,boon} from './epic.js';

// EL-UA stores prestige levels as 1–10. Total character level can be different,
// especially for multiclass characters admitted by the GM.
const codices=['Кодекс жахіть','Вищий кодекс жахіть','Найвищий кодекс кошмарів'];
const evolutions=['Перша','Друга','Третя'].map(n=>n+' еволюція накладання заклять');
const pages={boon:'optionalfeatures.html',feat:'feats.html',optionalfeature:'optionalfeatures.html',spell:'spells.html'};
const inFlight=new WeakSet();

export function progression(cls,level,known) {
    const rank=Math.min(3,Math.floor(level/2));
    const last=list=>list.reduce((n,name,i)=>known.has(name)?i+1:n,0);
    const overlord=cls==='Володар';
    const tier=overlord?last(codices):cls==='Первісний'?last(evolutions):
        ['Архімаг','Архонт','Вознесений'].includes(cls)?rank:0;
    // A higher codex grants additional spells and also permits replacements.
    const limit=overlord?codices.reduce((n,name,i)=>known.has(name)?n+i+2:n,0):
        cls==='Архонт'?level:cls==='Архімаг'?3+2*(level-2):null;
    return {feats:[1,5,9].filter(n=>level>=n).length,invocations:overlord?Math.floor(level/2):0,tier,limit};
}


function same(item,entry) {
    const name=epicName(item);
    return name?name===entry.name.toLowerCase():item.name===entry.name;
}
function catalog(data) {
    const from=kind=>(data[kind]??[]).filter(e=>e.source===SOURCE);
    return {
        classes:from('class'),feats:from('feat').filter(e=>e.category==='EL'),
        boons:from('optionalfeature').filter(e=>e.featureType?.includes('EL:14')),
        invocations:from('optionalfeature').filter(e=>e.featureType?.includes('EL:15')),
        spells:from('spell').filter(e=>e.level>=10&&e.level<=12)
    };
}

export function available(items,book) {
    const item=items.find(i=>i.type==='class'&&i.flags?.plutonium?.source===SOURCE);
    const level=Number(item?.system.levels);
    if(!Number.isInteger(level)||level<1||level>10) return;
    const cls=book.classes.find(c=>same(item,c));
    if(!cls) return;
    const features=items.filter(i=>i.type==='feat'&&!['classFeature','subclassFeature'].includes(i.flags?.plutonium?.page));
    const owned=list=>features.filter(i=>list.some(e=>same(i,e)));
    const grants=new Set([...codices,...evolutions].filter(name=>features.some(i=>same(i,{name}))));
    const rules=progression(cls.name,level,grants);
    const feats=owned(book.feats),invocations=owned(book.invocations);
    const spells=book.spells.filter(e=>e.classes?.fromClassList?.some(c=>c.name===cls.name&&c.source===SOURCE));
    const known=spells.filter(e=>items.some(i=>i.type==='spell'&&same(i,e)));
    const remaining=(list,have,max)=>have.length>=max?[]:list.filter(e=>e.repeatable||!have.some(i=>same(i,e)));
    const pact=items.map(boon).find(Boolean);
    return {cls,level,rules,feats,invocations,known,pact,
        boon:cls.name==='Володар'&&!pact?book.boons:[],
        feat:remaining(book.feats,feats,rules.feats),
        optionalfeature:remaining(book.invocations,invocations,rules.invocations).filter(e=>{
            const min=e.prerequisite?.[0]?.level?.level;
            const prev=codices.indexOf(e.name)-1;
            return min<=level+20 && (prev<0||grants.has(codices[prev]));
        }),
        spell:rules.limit!==null&&cls.name!=='Архімаг'&&known.length>=rules.limit?[]:spells.filter(e=>e.level<=rules.tier+9&&!known.includes(e))
    };
}

export function epicChoices(comp,ui) {
    const actor=comp._actor;
    if(!actor?.isOwner||!game.settings.get(MODULE_ID,'epicLevels')) return;
    const items=()=>Array.from(actor.items.values());
    const book=catalog(comp._data);
    const owned=()=>items().find(i=>i.type==='class'&&i.flags?.plutonium?.source===SOURCE);
    if(!owned()&&!book.classes.length) return;
    const originalSave=comp._pHandleSaveClick_postSave;
    const pending=[];
    function target() {
        if(typeof originalSave!=='function') return;
        const state=comp._compClass?._state;
        for(let i=0;i<=state?.class_ixMax;i++) {
            const cls=comp._data.class[state['class_'+i+'_ixClass']];
            if(cls?.source!==SOURCE) continue;
            const level=Number(state['class_'+i+'_targetLevel']);
            if(level>(owned()?.system.levels??0)&&level<=10) return {cls,level};
        }
    }
    function read() {
        const next=target();
        if(!next) return available(items(),book);
        const projected={name:next.cls.name,type:'class',system:{levels:next.level},flags:{plutonium:{source:SOURCE}}};
        const additions=pending.filter(x=>x.cls===next.cls&&x.level===next.level)
            .map(({kind,entry})=>({type:kind==='spell'?'spell':'feat',name:entry.name}));
        return available([projected,...items(),...additions],book);
    }
    // Stage only explicitly confirmed selections for a level which the actor
    // doesn't own yet. Native Finalize must succeed before we touch the sheet.
    async function save(...args) {
        const planned=pending.slice();
        const result=await originalSave.apply(this,args);
        for(const {cls,level,kind,entry} of planned) {
            const actual=available(items(),book);
            if(actual?.cls!==cls||actual.level!==level||!actual[kind].includes(entry)) {
                globalThis.ui.notifications.warn('Epic Legacy · '+t('Пропущено ','Skipped ')+entry.name);
                continue;
            }
            await importOne(kind,entry,true);
        }
        pending.length=0;
        return result;
    }
    if(typeof originalSave==='function') comp._pHandleSaveClick_postSave=save;
    const box=document.createElement('section');
    box.className='fantik-epic-choices ve-no-shrink';
    const selected=new Map();
    let signature,current,busy=false,alive=true,lastTarget;
    const hidden=new Set();
    function restore() {
        for(const node of hidden) node.hidden=false;
        hidden.clear();
    }
    const t=(uk,en)=>ui.language()==='uk'?uk:en;
    const pair=(entry,kind)=>ui.getPair(entry,pages[kind]??'classes.html')?.[ui.language()];
    const title=(entry,kind)=>pair(entry,kind)?.name??entry.name;
    function add(parent,tag,text,css) {
        const el=document.createElement(tag);
        if(css) el.className=css;
        if(text) el.textContent=text;
        if(tag==='button') el.type='button';
        parent.append(el);
        return el;
    }
    function refresh() {
        signature=null;
        if(alive&&current) draw(current);
    }
    async function importOne(kind,entry,finalizing=false) {
        const check=()=>finalizing?available(items(),book):read();
        if(inFlight.has(actor)||busy||!actor.isOwner||!entry||!check()?.[kind].includes(entry)) return refresh();
        const next=!finalizing&&target();
        if(next) {
            pending.push({...next,kind,entry});
            selected.delete(kind);
            return refresh();
        }
        inFlight.add(actor);
        busy=true;
        refresh();
        try {
            const api=game.plutonium??globalThis.plutonium??game.modules.get('plutonium').api;
            const importer=await api.importer.pGetImporter({page:pages[kind]});
            if((!alive&&!finalizing)||!check()?.[kind].includes(entry)) return;
            const before=actor.items.size;
            await importer.pImportEntry(foundry.utils.deepClone(entry),new api.importer.ImportOpts({actor}));
            if(actor.items.size>before&&items().some(i=>same(i,entry))) {
                selected.delete(kind);
                globalThis.ui.notifications.info('Epic Legacy · '+title(entry,kind)+' → '+actor.name);
            } else globalThis.ui.notifications.warn(t('Запис не додано.','No entry was added.'));
        } catch(error) {
            console.error(MODULE_ID,'Epic Legacy',error);
            globalThis.ui.notifications.error('Epic Legacy · '+error.message);
        } finally {
            inFlight.delete(actor);
            busy=false;
            refresh();
        }
    }
    function picker(kind,caption,entries,count) {
        const group=add(box,'div',null,'fantik-el-group');
        add(group,'strong',caption+(count?' · '+count:''));
        if(!entries.length) return;
        const row=add(group,'div',null,'fantik-el-row');
        const select=add(row,'select');
        select.setAttribute('aria-label',caption);
        select.dataset.kind=kind;
        const submit=add(row,'button',target()?t('Обрати','Select'):t('Додати на аркуш','Add to sheet'),'ve-btn ve-btn-primary ve-btn-sm');
        const preview=add(group,'div',null,'fantik-el-text');
        const choices=entries.map(e=>({e,name:title(e,kind)})).sort((a,b)=>
            (kind==='spell'?a.e.level-b.e.level:0)||a.name.localeCompare(b.name,ui.language()));
        select.add(new Option(t('Оберіть…','Choose…'),''));
        for(const {e,name} of choices) {
            const label=kind==='spell'?t('Епічне коло ','Tier ')+(e.level-9)+' · '+name:name;
            select.add(new Option(label,e.name));
        }
        if(entries.includes(selected.get(kind))) select.value=selected.get(kind).name;
        const update=()=>{
            const entry=entries.find(e=>e.name===select.value);
            selected.set(kind,entry);
            select.disabled=busy;
            submit.disabled=busy||!entry;
            preview.innerHTML=entry?description(pair(entry,kind)??entry)??'':'';
        };
        select.addEventListener('change',update);
        submit.addEventListener('click',()=>importOne(kind,selected.get(kind)));
        update();
    }
    function draw(active) {
        if(current!==active) restore();
        current=active;
        const magic=active.name==='Spells';
        const host=active.wrpTab.querySelector('.ve-overflow-y-auto');
        if(!host||!['Class','Feats','Spells'].includes(active.name)) {
            box.remove();
            signature=null;
            return;
        }
        const next=target();
        if(pending.some(x=>x.cls!==next?.cls||x.level!==next?.level)) pending.length=0;
        if(!next&&!owned()) {box.remove();restore();signature=null;lastTarget=null;return;}
        const data=read();
        const key=[next?.level,pending.length,active.name,ui.language(),data?.level,data?.pact,data?.feats.length,data?.invocations.length,
            data?.rules.tier,data?.known.map(e=>e.name),busy,title(data?.cls??book.classes[0]??{name:''},'class')].join('|');
        if(key===signature&&box.parentElement===host&&(!magic||host.lastElementChild===box)) return;
        signature=key;
        box.replaceChildren();
        if(magic) host.append(box);
        else host.prepend(box);
        if(!data) {
            add(box,'strong','Epic Legacy');
            add(box,'div',t('Відкрийте Charactermancer із джерелом Epic Legacy · EL-UA.','Open Charactermancer with Epic Legacy · EL-UA selected.'));
            return;
        }
        const {cls,level,rules,feats,invocations,known}=data;
        if(active.name==='Feats') for(const el of host.querySelectorAll('i.ve-muted')) {
            if(!el.hidden&&['No feats are available for your current build.','Для цього персонажа зараз немає доступних рис.'].includes(el.textContent.trim())) {
                el.hidden=true;
                hidden.add(el);
            }
        }
        if(next&&next.level!==lastTarget&&active.name==='Class') host.scrollTop=0;
        lastTarget=next?.level;
        const listOwned=(list,entries,kind)=>{
            if(list.length) add(box,'div',list.map(item=>{
                const entry=entries.find(e=>same(item,e));
                return entry?title(entry,kind):item.name;
            }).join(' · '));
        };
        const count=(list,max)=>list.length+' / '+max;
        add(box,'strong','Epic Legacy · '+title(cls,'class')+' '+level,'fantik-el-head');
        if(next) {
            add(box,'small',t('Вибране додасться після завершення підвищення рівня.','Selections are imported after you finalize the level up.'));
            for(const p of pending) add(box,'div','✓ '+title(p.entry,p.kind));
            if(pending.length) add(box,'button',t('Скасувати останній вибір','Undo last selection'),'ve-btn ve-btn-default ve-btn-sm')
                .addEventListener('click',()=>{pending.pop();refresh();});
        }
        if(!magic) {
            picker('feat',t('Епічна риса','Epic feat'),data.feat,count(feats,rules.feats));
            if(!next) listOwned(feats,book.feats,'feat');
            if(data.feat.length) add(box,'small',t('Якщо ви натомість підвищили характеристики, пропустіть вибір риси.',
                'Skip this choice if you increased ability scores instead.'));
            if(data.boon.length) picker('boon',t('Епічний дар пакту','Epic Pact Boon'),data.boon);
            if(data.pact&&cls.name==='Володар') {
                const entry=book.boons.find(e=>e.name===data.pact);
                add(box,'strong',entry?title(entry,'boon'):data.pact);
            }
            if(rules.invocations) {
                picker('optionalfeature',t('Епічна інвокація','Epic invocation'),data.optionalfeature,count(invocations,rules.invocations));
                if(!next) listOwned(invocations,book.invocations,'optionalfeature');
                if(data.optionalfeature.length) add(box,'small',t('Перевірте передумови в описі. «Кодекс жахіть» потребує Пакту фоліанта.',
                    'Check prerequisites in the description. Codex of Nightmares requires Pact of the Tome.'));
            }
            if(rules.tier||known.length) {
                const tab=comp._tabs.find(x=>x.name==='Spells');
                if(tab) add(box,'button',t('Перейти до епічних заклять','View epic spells'),'ve-btn ve-btn-default ve-btn-sm')
                    .addEventListener('click',()=>{
                        tab.btnTab.click();
                        requestAnimationFrame(()=>box.scrollIntoView({block:'end'}));
                    });
            }
            return;
        }
        if(!rules.tier&&!known.length&&cls.name!=='Володар') {box.remove();return;}
        if(rules.tier) {
            picker('spell',t('Епічні закляття','Epic spells'),data.spell,
                rules.limit==null?'':count(known,rules.limit));
        } else if(cls.name==='Володар') {
            add(box,'div',t('Для вивчення заклять оберіть «Кодекс жахіть» на вкладці «Клас». Потрібен Пакт фоліанта.',
                'Choose Codex of Nightmares on the Class tab to learn spells. Requires Pact of the Tome.'));
        }
        for(const tier of [1,2,3]) {
            const list=known.filter(e=>e.level===tier+9);
            if(!list.length) continue;
            add(box,'strong',t('Епічне коло ','Tier ')+tier);
            for(const e of list) {
                const details=add(box,'details');
                add(details,'summary',title(e,'spell'));
                details.addEventListener('toggle',()=>{
                    if(details.open&&!details.querySelector('div'))
                        add(details,'div',null,'fantik-el-text').innerHTML=description(pair(e,'spell')??e)??'';
                });
            }
        }
    }
    return {draw,close(){
        alive=false;
        restore();
        box.remove();
        if(comp._pHandleSaveClick_postSave===save) comp._pHandleSaveClick_postSave=originalSave;
    }};
}
