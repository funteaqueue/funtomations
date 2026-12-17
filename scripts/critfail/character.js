import {epicChoices} from './choices.js';
import {listPack,listIndex} from './import.js';
import {featureBody,epicSources,previewHTML,bindPreviewRolls,warmEpic} from './catalog.js';

// Plutonium keeps all nine tabs in the DOM. Index only the active tab's data.
const pages={class:'classes',subclass:'classes',background:'backgrounds',race:'races',feat:'feats',
    item:'items',spell:'spells',optionalfeature:'optionalfeatures'};
const tabs={
    Class:['class','subclass'], 'Origin (Background)':['background'], 'Origin (Species)':['race'],
    Abilities:['race','background','feat'], 'Starting Equipment':['item'], 'Equipment Shop':['item'],
    Spells:['spell'], Feats:['feat']
};
const names={
    'Hit Points Increase Mode':'Спосіб збільшення очок здоров’я','Hit Points':'Очки здоров’я',
    'Hit Dice:':'Кістки здоров’я:', 'Hit Points:':'Очки здоров’я:', 'Hit Points at Higher Levels:':'Очки здоров’я на вищих рівнях:',
    Level:'Рівень',Features:'Особливості','Proficiency Bonus':'Бонус майстерності','Saving Throw Proficiencies':'Володіння рятівними кидками',
    'Skill Proficiencies':'Володіння навичками','Tool Proficiencies':'Володіння інструментами',
    'Weapon Proficiencies':'Володіння зброєю','Armor Proficiencies':'Володіння обладунками',
    Class:'Клас','Origin (Background)':'Походження (передісторія)','Origin (Species)':'Походження (вид)',
    'Origin (Other)':'Походження (інше)',Abilities:'Характеристики','Starting Equipment':'Спорядження',
    'Equipment Shop':'Крамниця',Spells:'Закляття',Feats:'Риси',
    'Select a Class':'Виберіть клас','Select a Subclass':'Виберіть підклас',
    'Select a Background':'Виберіть передісторію','Select a Species':'Виберіть вид',
    'Select a Feat':'Виберіть рису','Add Extra Feat':'Додати рису','Add Another Class':'Додати клас',
    'Select Levels':'Виберіть рівні','Primary Class':'Основний клас',
    'Previous':'Назад','Next':'Далі','Finalize':'Завершити',Filter:'Фільтр'
};
const original=new WeakMap(), replacements=new WeakMap();
function display(input,fn) {
    const saved=original.get(input);
    const value=input.value===saved?.last?saved.value:input.value;
    const last=fn(value);
    if(input.value!==last) input.value=last;
    original.set(input,{value,last});
}

// Replace only the static rules text. Retain all original nodes and handlers for EN/UA restoration.
function preview(el,record,lang,getPair,header=null) {
    const prev=replacements.get(el);
    if(prev?.box.parentNode===el) {
        if(record===prev.record) return;
        prev.box.replaceWith(...prev.nodes);
    }
    replacements.delete(el);
    if(!record || el.querySelector('input,select,textarea,button,[contenteditable=true]')) return;
    const depth=header?Number(header.className.match(/ve-rd__h--(\d+)/)?.[1]??1)-1:0;
    const html=header?featureBody(record,depth):previewHTML(record,lang,getPair);
    if(!html) return;
    const nodes=[...el.childNodes].filter(n=>n!==header);
    if(!nodes.length) return;
    const box=document.createElement(el.tagName==='TABLE'?'tbody':'div');
    box.className='fantik-mancer-preview';
    const content=document.createElement('template');
    content.innerHTML=html;
    const rendered=content.content.firstElementChild;
    if(box.tagName==='TBODY'){
        if(rendered?.matches('table.ve-stats'))box.append(...rendered.rows);
        else box.innerHTML='<tr><td colspan="6">'+html+'</td></tr>';
    }else if(header && rendered?.matches('.ve-rd__b')){
        box.append(...rendered.childNodes);
    }else box.append(content.content);
    if(box.querySelector('.ve-roller'))bindPreviewRolls(box,el);
    el.insertBefore(box,nodes[0]);
    for(const node of nodes) node.remove();
    replacements.set(el,{box,nodes,record});
}

function alias(item,pair) {
    if(!item.values || !item._mutRegenSearchText) return;
    const alt=[pair.uk?.name,pair.en?.name].filter(n=>n&&n!==item.name).join(' ');
    if(!alt || item.values.fantikLocale===alt) return;
    item.values.fantikLocale=alt;
    item._mutRegenSearchText();
}

export function openCharacter(app,ui) {
    const comp=app._comp, data=comp?._data,root=app.element;
    if(!data || !comp._tabs) return;
    const epic=comp._actor && epicChoices(comp,ui);
    const searchKeys=new WeakMap();
    const requested=new Set(), indexes=new Map();
    let disposed=false;
    function request(key) {
        if(requested.has(key)) return;
        requested.add(key);
        const task=key==='Epic'?warmEpic():listPack(key).then(dict=>ui.pageData.set(key,dict));
        task.then(()=>{
            if(disposed) return;
            indexes.clear();
            redraw();
            for(const fn of popupViews.values()) fn();
        }).catch(error=>console.warn('Fantik Charactermancer',key,error));
    }
    function index(kind) {
        const page=pages[kind];
        if(!page) return;
        if(indexes.has(kind)) return indexes.get(kind);
        const records=kind==='subclass' && !data.subclass?.length
            ?(data.class??[]).flatMap(cls=>cls.subclasses??[])
            :data[kind]??[];
        if(records.some(e=>epicSources.has(e?.source))) request('Epic');
        if(!ui.pageData.has(page)) request(page);
        const labels=new Map(),hashes=new Map();
        if(!ui.pageData.has(page) && !records.some(e=>epicSources.has(e?.source))) {
            indexes.set(kind,{labels,hashes});
            return indexes.get(kind);
        }
        const builder=UrlUtil.URL_TO_HASH_BUILDER[kind];
        for(const entry of records) {
            if(!entry?.name || !entry.source) continue;
            const pair=ui.getPair(entry,page+'.html');
            if(!pair?.uk) continue;
            const suffix=' ['+Parser.sourceJsonToAbv(entry.source)+']';
            labels.set(entry.name+suffix,{pair,suffix});
            if(!labels.has(entry.name)) labels.set(entry.name,{pair,suffix:''});
            if(builder) hashes.set(builder(entry).toLowerCase(),pair);
            // The subclass stat header uses name_source, not the class page state hash.
            if(kind==='subclass')hashes.set(UrlUtil.encodeForHash([entry.name,entry.source]),pair);
        }
        const result={labels,hashes};
        indexes.set(kind,result);
        return result;
    }

    function dropdowns(tab,kinds,lang) {
        const maps=kinds.map(k=>index(k).labels);
        const local=value=>{
            for(const labels of maps) {
                const found=labels.get(value);
                if(found) return (found.pair[lang]?.name??value.slice(0,value.length-found.suffix.length))+found.suffix;
            }
            return lang==='uk'?names[value]??value:value;
        };
        for(const el of tab.querySelectorAll('.ve-ui-sel2__disp-option')) {
            ui.text(el,v=>{
                const label=local(v);
                const pair=maps.map(m=>m.get(v)).find(Boolean)?.pair;
                if(pair) searchKeys.set(el,[v,pair.uk.name,pair.en?.name].join(' ').toLowerCase());
                return label;
            });
        }
        for(const input of tab.querySelectorAll('.ve-ui-sel2__ipt-display')) display(input,local);
    }

    function classFeatures(tab,lang) {
        const state=comp._compClass?._state;
        if(!state) return;
        const labels=new Map(), features=new Map(),columns=new Map();
        for(let i=0;i<=state.class_ixMax;i++) {
            const cls=data.class[state['class_'+i+'_ixClass']];
            if(cls && epicSources.has(cls.source)) {
                const groups=ui.getPair(cls,'classes.html')?.[lang]?.raw?.classTableGroups;
                cls.classTableGroups?.forEach((g,i)=>g.colLabels?.forEach((v,j)=>{
                    const label=groups?.[i]?.colLabels?.[j];
                    if(typeof label==='string' && !label.includes('{@')) columns.set(v,label);
                }));
            }
            const sub=cls?.subclasses?.[state['class_'+i+'_subclass_ixSubclass']];
            for(const obj of [cls,sub]) {
                if(!obj) continue;
                labels.set(obj.name,ui.getPair(obj,'classes.html')?.[lang]?.name??obj.name);
                for(const f of obj.classFeatures??obj.subclassFeatures??[]) {
                    const page=f.subclassFeature?'subclassFeature':'classFeature';
                    for(const {entity:raw} of f.linkedEntityInfos??[]) {
                        if(!raw || (raw.__prop && raw.__prop!==page)) continue;
                        const pair=ui.getPair(raw,page);
                        if(!pair?.uk) continue;
                        const r=pair[lang];
                        labels.set(raw.name,r?.name??raw.name);
                        const record=r && (r.standard || r.raw.source!==raw.source)?r:undefined;
                        features.set(raw.source+'|'+raw.level+'|'+raw.name,{name:r?.name??raw.name,record});
                    }
                }
            }
        }
        for(const node of tab.querySelectorAll('.cls__squash_header'))
            ui.text(node,v=>columns.get(v)??v);
        for(const node of tab.querySelectorAll('label.veapp__list-row > span:last-child,.ve-cls-tbl .ve-inline-block,.ve-rd__h--0 > .entry-title-inner'))
            ui.text(node,v=>v.split(', ').map(x=>labels.get(x)??x).join(', '));
        for(const block of tab.querySelectorAll('[data-roll-name-ancestor][data-source]')) {
            if(block.closest('.fantik-mancer-preview'))continue;
            const m=/^Level (\d+): (.+)$/.exec(block.dataset.rollNameAncestor);
            if(!m) continue;
            const f=features.get(block.dataset.source+'|'+m[1]+'|'+m[2]);
            const h=block.firstElementChild;
            if(!f||!h?.matches('.ve-rd__h')) continue;
            ui.text(h.querySelector('.entry-title-inner'),()=> (lang==='uk'?'Рівень ':'Level ')+m[1]+': '+f.name);
            preview(block,f.record,lang,ui.getPair,h);
        }
    }

    function rows(list,entries,kind,lang) {
        if(!list?.items || !entries) return;
        for(const item of list.items) {
            const raw=entries[listIndex(item)];
            if(!raw) continue;
            const pair=ui.getPair(raw,pages[kind]+'.html');
            if(!pair?.uk) continue;
            alias(item,pair);
            const row=item._ele;
            if(!row?.isConnected) continue;
            for(const cell of row.querySelectorAll(':scope > .ve-lst__wrp-cells > *, :scope > .veapp__list-row-hoverable > span, :scope.manc__list-row > div:first-child'))
                ui.text(cell,v=>v===raw.name||v===item.name?pair[lang]?.name??v:v);
        }
    }
    function tables(tab,kinds,lang,owner=app) {
        for(const table of tab.querySelectorAll('table.ve-stats')) {
            const th=table.querySelector('th[data-page][data-hash]');
            if(th) {
                const hash=th.dataset.hash.toLowerCase();
                const pair=kinds.filter(k=>pages[k]+'.html'===th.dataset.page)
                    .map(k=>index(k).hashes.get(hash)).find(Boolean);
                if(!pair) continue;
                tablePairs.set(table,pair);
            }
            const pair=tablePairs.get(table);
            if(pair){
                if(!table.closest('.ve-hidden'))ui.requestDetails(pair[lang],owner);
                preview(table,pair[lang],lang,ui.getPair);
            }
        }
    }
    const tablePairs=new WeakMap();

    function draw() {
        const lang=ui.language();
        ui.mountToggle(app,true);
        const active=comp._tabs.find(t=>t.wrpTab && !t.wrpTab.classList.contains('ve-hidden'));
        if(!active) return;
        const tab=active.wrpTab;
        const kinds=tabs[active.name]??[];
        for(const btn of root.querySelectorAll('.ve-ui-tab__btn-tab-head,.manc__window button:not(.manc__list-row-button),.manc__window .ve-bold,.ve-cls-tbl th'))
            if(btn.closest('.ve-ui-tab__wrp-tab-body')===null || tab.contains(btn))
                ui.text(btn,v=>lang==='uk'?names[v]??v:v);
        if(kinds.length===0) return;
        dropdowns(tab,kinds,lang);
        if(active.name==='Class') classFeatures(tab,lang);
        // Stat generation renders selected feats as links rather than dropdowns.
        if(kinds.includes('feat')) {
            for(const link of tab.querySelectorAll('a[data-vet-page="feats.html"],a[href*="feats.html#"]')) {
                const hash=link.dataset.vetHash??link.hash.slice(1);
                const pair=index('feat').hashes.get(hash.toLowerCase());
                if(pair) ui.text(link,v=>pair[lang]?.name??v);
            }
        }
        if(active.name==='Spells') {
            for(const group of comp._compSpell?._compsSpellSpells??[])
                for(const level of group?._compsLevel??[])
                    rows(level?._list,data.spell,'spell',lang);
        }
        if(active.name==='Equipment Shop') {
            const m=comp._compEquipment?._compEquipmentShopGold?._modalFilter;
            rows(m?._list,m?._allData,'item',lang);
        }
        if(active.name==='Starting Equipment') {
            for(const link of tab.querySelectorAll('a[href*="items.html#"]')) {
                const pair=index('item').hashes.get(link.hash.slice(1).toLowerCase());
                if(pair) ui.text(link,v=>pair[lang]?.name??v);
            }
        }
        tables(tab,kinds,lang);
        epic?.draw(active);
    }

    // Only bind a secondary Filter/Search window if this character's own Plutonium
    // list has been attached to it. Other Foundry dialogs are never translated.
    const popupViews=new Map();
    const popup=other=>{
        requestAnimationFrame(()=>{
            if(disposed||!other.rendered) return;
            for(const [kind,m] of [
                ['feat',comp._compFeat?._modalFilterFeats],['background',comp._compBackground?._modalFilterBackgrounds],
                ['race',comp._compRace?._modalFilterRaces],['class',comp._compClass?._modalFilterClasses],
                ['spell',comp._compSpell?._modalFilterSpells]
            ]) {
                if(!m?._list?.visibleItems?.some(i=>other.element.contains(i._ele))) continue;
                const paint=ui.track(other,()=>{
                    ui.mountToggle(other,true);
                    index(kind);
                    rows(m._list,m._allData,kind,ui.language());
                    tables(other.element,kind==='class'?['class','subclass']:[kind],ui.language(),other);
                },'.ve-lst__wrp-cells,.ve-ui-list__wrp-preview,table.ve-stats',()=>popupViews.delete(other),kind);
                popupViews.set(other,paint);
                paint();
                break;
            }
        });
    };
    const opened=Hooks.on('renderTempApplication',popup);
    const closed=Hooks.on('closeTempApplication',other=>popupViews.get(other)?.disconnect());
    // The dropdown caches its original display strings in a closure. Keep its
    // source/edition filters intact and only narrow its available choices.
    const searchEvents=['input','keydown','change','focusout'];
    const filtered=new Set();
    function clearSearch() {
        for(const el of filtered) el.style.removeProperty('display');
        filtered.clear();
    }
    function search(event) {
        const wrap=event.target.closest('.ve-ui-sel2__wrp');
        if(!wrap) return;
        const input=wrap.querySelector('.ve-ui-sel2__ipt-search');
        const options=[...wrap.querySelectorAll('.ve-ui-sel2__disp-option')];
        if(!input || !options.some(el=>searchKeys.has(el))) return;
        if(event.type==='focusout') {
            if(!wrap.contains(event.relatedTarget)) {
                clearSearch();
                input.value='';
            }
            return;
        }
        if(event.type==='keydown') {
            const key=event.key;
            if(key==='Tab'||key==='Escape') return;
            if(event.target!==input && !filtered.size) return;
            event.stopPropagation();
            if(event.isComposing||!['Enter','ArrowDown','ArrowUp'].includes(key)) return;
            event.preventDefault();
            const visible=options.filter(el=>!el.classList.contains('ve-hidden')&&!filtered.has(el));
            if(key==='Enter') {
                const selected=event.target===input?visible[0]:event.target;
                selected?.click();
                return;
            }
            const ix=visible.indexOf(event.target)+(key==='ArrowUp'?-1:1);
            (visible[ix]??input).focus();
            return;
        }
        if(event.target!==input) return;
        event.stopPropagation();
        clearSearch();
        const query=input.value.trim().toLowerCase();
        if(!query) return;
        for(const el of options) {
            if((searchKeys.get(el)??el.textContent.toLowerCase()).includes(query)) continue;
            el.style.setProperty('display','none','important');
            filtered.add(el);
        }
    }
    for(const type of searchEvents) root.addEventListener(type,search,true);
    function cleanup() {
        clearSearch();
        for(const type of searchEvents) root.removeEventListener(type,search,true);
        disposed=true;
        epic?.close();
        Hooks.off('renderTempApplication',opened);
        Hooks.off('closeTempApplication',closed);
        for(const view of popupViews.values()) view.disconnect();
        for(const type of ['click','change','keyup']) root.removeEventListener(type,onAction,true);
    }
    function onAction(event) {
        if(event.type==='keyup' && event.key!=='Enter') return;
        redraw();
    }
    const redraw=ui.track(app,draw,'.ve-ui-sel2__disp-option,.ve-ui-sel2__wrp,.veapp__list-row,table.ve-stats,.ve-rd__h,.ve-cls-tbl,a[href*="items.html#"],a[data-vet-page="feats.html"],a[href*="feats.html#"]',cleanup);
    for(const type of ['click','change','keyup']) root.addEventListener(type,onAction,true);
    redraw();
}
