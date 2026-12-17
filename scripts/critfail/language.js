import {monsterControls,monsterImported} from './monster.js';
import {legacyNodes} from './legacy-circles.js';
import {lookup,pack,listIndex,listPack,loadRecord} from './import.js';
import {MODULE_ID} from '../framework/constants.js';
import {translation,description,previewHTML,bindPreviewRolls,label,canRead,epicRow,warmEpic,epicSources} from './catalog.js';

const setting='contentLanguage';
const texts=new WeakMap(), bodies=new WeakMap();
let language='uk';
const actions={
    'Накласти':'Cast','Ближня атака':'Melee attack','Дальня атака':'Ranged attack',
    'Шкода':'Damage','Початкова шкода':'Initial damage','Додатково за раунд':'Extra per round',
    'Колір':'Color','Приріст за раунд':'Increase per round','Блискавка':'Lightning','Опади':'Rain',
    'Предмети':'Objects','Споруди та предмети':'Structures and objects','Завершення':'End of spell',
    'За рівень комірки':'Per slot level','Відновлення':'Healing','Втрата ОЗ':'Hit point loss',
    'Кінець ходу':'End of turn','Наступні ходи':'Later turns','Цілі, що пережили стискання':'Survivors',
    'Вибух':'Explosion','Зіткнення':'Slam','За хід':'Per turn','Розрив':'Rupture','Кошмар':'Nightmare',
    'Наступний хід':'Next turn','Червоний':'Red','Оранжевий':'Orange','Жовтий':'Yellow','Зелений':'Green',
    'Синій':'Blue','Індиго':'Indigo','Фіолетовий':'Violet','Лава':'Lava','Кидок':'Throw',
    'Додаткова шкода':'Additional damage','Зменшення максимуму ОЗ':'Hit point maximum reduction',
    'Створити божественну іскру':'Create Divine Spark','Перевірка · СК 24 / 28':'Check · DC 24 / 28'
};
function actionName(name) {
    if(language==='uk') return name.replace('Витратити комірку · щабель','Витратити комірку · епічне коло').replace('Епічні закляття · щабель','Епічне коло');
    return actions[name]??name.replace('Рятівний кидок','Saving throw')
        .replace('Витратити комірку · епічне коло','Spend slot · tier').replace('Епічне коло','Tier').replace('Витратити комірку · щабель','Spend slot · tier').replace('Епічні закляття · щабель','Epic spells · tier');
}

// Only presentation nodes are changed. Keep native nodes and event handlers for restoration.
function text(el,fn) {
    if(!el||el.isContentEditable||el.matches('input,textarea,select,option')) return;
    for(const node of el.childNodes) {
        if(node.nodeType!==Node.TEXT_NODE||!node.data.trim()) continue;
        const prev=texts.get(node);
        const base=prev?.last===node.data?prev.base:node.data;
        const value=fn(base.trim())||base.trim();
        const last=base.replace(base.trim(),()=>value);
        if(node.data!==last) node.data=last;
        texts.set(node,{base,last});
    }
}

function body(el,record,doc) {
    if(!el||el.isContentEditable||el.closest('prose-mirror,.ProseMirror,[contenteditable=true]')||
        el.querySelector('textarea,prose-mirror,.ProseMirror,[contenteditable=true]')) return;
    const state=bodies.get(el);
    if(state?.wrapper.parentNode===el&&state.record===record) return;
    if(state?.wrapper.parentNode===el) state.wrapper.replaceWith(...state.nodes);
    bodies.delete(el);
    // Keep existing Foundry enrichments, links and annotations in the stored language.
    if(!doc.preview && doc.system?.description?.value) {
        const source=doc.system.description.value.replace(/<[^>]*>/g,'').slice(0,800);
        if ((/[А-Яа-яҐґЄєІіЇї]/.test(source)?'uk':'en')===language) {
            if(language==='uk') legacyNodes(el);
            return;
        }
    }
    const html=doc.preview?previewHTML(record,language,getPair):description(record);
    if(!html) return;
    const nodes=[...el.childNodes].filter(n=>!n.matches?.('.item-properties,.pills'));
    if(!nodes.length) return;
    const wrapper=document.createElement('div');
    wrapper.className='fantik-local-description';
    if(record?.kind==='monster')wrapper.classList.add('fantik-monster');
    wrapper.innerHTML=html;
    if(doc.preview)bindPreviewRolls(wrapper,el);
    el.insertBefore(wrapper,nodes[0]);
    nodes.forEach(node=>node.remove());
    bodies.set(el,{wrapper,nodes,record});
    if (!doc.preview && (html.includes('[[')||html.includes('@UUID['))) {
        foundry.applications.ux.TextEditor.implementation.enrichHTML(html,{
            relativeTo:doc.preview?undefined:doc,rollData:doc.getRollData?.(),secrets:doc.isOwner??false
        }).then(result=>{
            if (wrapper.parentNode===el && result!==html) wrapper.innerHTML=result;
        }).catch(error=>console.warn(MODULE_ID,error));
    }
}

function rename(el,doc,r) {
    text(el,name=>name===doc.name?label(r,language):name);
}
function activities(root) {
    for(const title of root.querySelectorAll('[data-activity-id] .name-stacked .title, .subtitles > li > span'))
        text(title,actionName);
}
function sheet(app,root) {
    const doc=app.document;
    if(!canRead(doc)) return;
    const r=translation(doc,language);
    if(!r) return;
    const title=label(r,language);
    text(root.querySelector('.window-title'),value=>title?value.replace(doc.name,()=>title):value);
    rename(root.querySelector('.document-name'),doc,r);
    body(root.querySelector('[data-target="system.description.value"] .editor-content'),r,doc);
    activities(root);
    const original=doc.system?.materials?.value;
    const material=r.material?.text??r.material;
    if(original) for (const el of root.querySelectorAll('.spell-block .material'))
        text(el,value=>typeof material==='string'?value.replace(original,()=>material):value);
}

// Only Plutonium's current list gets aliases. Never change the original entry,
// the selected source, or the data passed to the importer.
const importerPages=new Set(['spells.html','feats.html','items.html','classes.html','classFeature',
    'subclassFeature','classfeatures.html','optionalfeatures.html','races.html','backgrounds.html','bestiary.html',
    'rewards.html','charcreationoptions.html']);
const cachedRows=new WeakMap();
function getPair(entry,page) {
    if (cachedRows.has(entry)) return cachedRows.get(entry);
    if(page==='classfeatures.html')page=entry.__prop==='subclassFeature'||entry.subclassShortName?'subclassFeature':'classFeature';
    const hashFn=UrlUtil.URL_TO_HASH_BUILDER[entry.__prop]??UrlUtil.URL_TO_HASH_BUILDER[page];
    if(!hashFn||!entry.source||!entry.name) return;
    let hash;
    try {hash=hashFn(entry);} catch {return;}
    if(!hash) return;
    const pl={hash,source:entry.source,page};
    let pair;
    if(epicSources.has(entry.source)) {
        const doc={preview:true,flags:{plutonium:pl}};
        const get=lang=>translation(doc,lang)??epicRow(entry.name,lang);
        pair={uk:get('uk'),en:get('en')};
    } else {
        const ref=lookup(pl);
        if(!ref) return;
        const dictionary=pageData.get(ref.page);
        // The canonical URL uses shortName, while the UA class dictionary uses the full subclass name.
        const fullKey=entry.__prop==='subclass'
            ? ['subclass',entry.name,entry.source,entry.className,entry.classSource,'','',''].join('|').toLowerCase()
            : undefined;
        const uk=(fullKey&&dictionary?.[fullKey])??dictionary?.[ref.hash];
        if(!uk?.name) return;
        const kind=entry.__prop??({'feats.html':'feat','spells.html':'spell','items.html':'item','bestiary.html':'monster',
            'classes.html':entry.className?'subclass':'class','backgrounds.html':'background','races.html':'race',
            'rewards.html':'reward','charcreationoptions.html':'charoption','optionalfeatures.html':'optionalfeature'})[page]??page;
        pair={uk:{...uk,kind,raw:entry,standard:true,hash:ref.hash}};
        if(ref.page==='items'||ref.page==='spells')pair.uk.detailPage=ref.page;
    }
    if(pair.uk) cachedRows.set(entry,pair);
    return pair;
}

// One in-flight read per record, including when two open windows show it.
const loadingDetails=new WeakMap();
function requestDetails(record,app){
    if(!record)return;
    const monster=record.kind==='monster'&&!record.sections&&/^monster[a-p]{16}$/.test(record.details);
    if(!monster&&!record.detailPage)return;
    let viewers=loadingDetails.get(record);
    if(!viewers){
        viewers=new Set();
        loadingDetails.set(record,viewers);
        const task=monster
            ?pack(record.details).then(group=>{record.sections=group[record.hash]??{};})
            :loadRecord({page:record.detailPage,hash:record.hash}).then(data=>{
                if(data)Object.assign(record,{entries:data.entries,higher:data.higher,material:data.material});
                delete record.detailPage;
            });
        task.then(()=>{for(const view of viewers)views.get(view)?.();})
            .catch(error=>console.warn(MODULE_ID,'Plutonium preview',error))
            .finally(()=>loadingDetails.delete(record));
    }
    viewers.add(app);
}

function importerRows(app) {
    const list=app._list;
    if(!Array.isArray(list?.items)) return;
    for(const i of list.items) {
        const cls=app._content.class?.[i.data?.ixClass];
        const entry=cls ? (i.data.ixSubclass==null ? cls : cls.subclasses?.[i.data.ixSubclass]) : app._content[listIndex(i)];
        if(!entry?.source) continue;
        const pair=getPair(entry,app._page);
        if(!pair?.uk) continue;
        const alias=[pair.uk.name,pair.en?.name].filter(x=>x&&x!==i.name).join(' ');
        if(alias && i.values && i.values.fantikLocale!==alias && typeof i._mutRegenSearchText==='function') {
            i.values.fantikLocale=alias;
            i._mutRegenSearchText();
        }
        const row=i._ele;
        if(!row?.isConnected) continue;
        const r=pair[language];
        if(cls){
            const cell=row.querySelector(':scope > .ve-col-9');
            text(cell,value=>value===entry.name||value===i.name ? r?.name??value : value);
            if(cell&&i.data.ixSubclass!=null) {
                const title=(language==='uk'?'Клас: ':'Class: ')+(getPair(cls,app._page)?.[language]?.name??cls.name);
                if(cell.title!==title) cell.title=title;
            }
        }else for(const cell of row.querySelectorAll(':scope > label > span')) {
            if(cell.childElementCount) continue;
            text(cell,value=>{
                if(value===entry.name || value===i.name) return r?.name??value;
                if (r?.tier && /^(10|11|12)th$/.test(value)) return (language==='uk'?'Епічне коло ':'Tier ')+r.tier;
                return value;
            });
        }
        const preview=row.querySelector('[data-data-type="primary"] .ve-ui-list__wrp-preview');
        if (preview) {
            if(!preview.closest('.ve-hidden'))requestDetails(r,app);
            body(preview,r,{preview:true});
        }
    }
}

const pageData=new Map();
function mountToggle(app,header=false) {
    const anchor=header ? app.element.querySelector('.window-title') : app.element.querySelector('input.search[type="search"]')?.parentElement;
    if(!anchor) return;
    let group=app.element.querySelector('.fantik-import-language');
    if(!group) {
        group=document.createElement('div');
        group.className='fantik-import-language';
        group.style.cssText='display:flex;align-items:center;flex-shrink:0;gap:2px;padding:2px 4px;border:1px solid var(--color-border-light-2,#666);background:rgba(128,128,128,.1)';
        group.setAttribute('role','group');
        group.setAttribute('aria-label','Мова перегляду й імпорту / Import language');
        for (const [lang,caption,title] of [['uk','UA','Українська'],['en','EN','English']]) {
            const btn=document.createElement('button');
            btn.type='button';
            btn.className='ve-btn ve-btn-5et';
            btn.title=title;
            btn.setAttribute('aria-label',title);
            btn.style.cssText='border:0;border-radius:3px;font:600 12px var(--font-primary);width:32px;height:100%;padding:0 5px';
            btn.dataset.lang=lang;
            btn.textContent=caption;
            btn.addEventListener('click',event=>{
                event.stopPropagation();
                if (lang===language) return;
                language=lang;
                refresh();
                game.settings.set(MODULE_ID,setting,lang).catch(error=>{
                    language=game.settings.get(MODULE_ID,setting);
                    refresh();
                    ui.notifications.error(error.message);
                });
            });
            group.append(btn);
        }
        if(header) {
            group.style.cssText+=';height:25px;margin:0 6px;border-radius:4px';
            group.addEventListener('pointerdown',e=>e.stopPropagation());
        }
        anchor.after(group);
    }
    for(const btn of group.children) {
        const selected=btn.dataset.lang===language;
        btn.setAttribute('aria-pressed',String(selected));
        btn.style.background=selected?'#276697':'transparent';
        btn.style.color=selected?'#fff':'inherit';
    }
}
function openImporter(app) {
    const content=app._page==='classes.html'&&Array.isArray(app._content?.class) ? app._content.class : app._content;
    if(!importerPages.has(app._page)||!Array.isArray(content)) {
        track(app,()=>mountToggle(app,!app.element.querySelector('input.search[type=search]')))();
        return;
    }
    const redraw=track(app,()=>{
        mountToggle(app);
        importerRows(app);
    },'.ve-ui-list__wrp-preview,.ve-ui-list__wrp-preview > table,.veapp__list-row,.veapp__list-row-inner--lazy,label.veapp__list-row-hoverable');
    redraw();
    if (content.some(e=>epicSources.has(e?.source)))
        warmEpic().then(redraw).catch(report);
    if (content.some(e=>e?.source&&!epicSources.has(e.source))) {
        const page=app._page.endsWith('.html') && app._page!=='classfeatures.html'?app._page.slice(0,-5):'classes';
        listPack(page).then(dict=>{pageData.set(page,dict);redraw();}).catch(report);
    }
    function report(error) {
        console.warn(MODULE_ID,'Plutonium language',error);
        ui.notifications.warn('critfail.art · переклад недоступний. Показано оригінал.');
    }
}
// Foundry invokes these hooks for Plutonium windows and individual item sheets.
// Do not observe the sidebar, chat, directory, or actor sheets.
const views=new Map();
let screens,loadingScreens;
function attachInterface(app,kind){
    loadingScreens??=import('./interface.js');
    loadingScreens.then(mod=>{
        screens=mod;
        if(views.has(app)&&app.rendered) screens.connect(app,{mountToggle,language:()=>language},kind);
    }).catch(error=>console.warn(MODULE_ID,'Plutonium UI',error));
}
function refresh() {
    for (const redraw of views.values()) redraw();
    screens?.refreshInterface();
}
function track(app,draw,selector,cleanup,kind) {
    views.get(app)?.disconnect();
    let frame=0,observer;
    const redraw=()=>{
        if(!frame) frame=requestAnimationFrame(()=>{
            frame=0;
            if(app.rendered && app.element?.isConnected) draw();
        });
    };
    if(selector) {
        observer=new MutationObserver(records=>{
            for(const {addedNodes} of records) for(const node of addedNodes) {
                if(node.nodeType===1 && (node.matches(selector)||node.querySelector(selector))) return redraw();
            }
        });
        observer.observe(app.element,{childList:true,subtree:true});
    }
    redraw.disconnect=()=>{
        observer?.disconnect();
        if(frame) cancelAnimationFrame(frame);
        screens?.disconnect(app);
        views.delete(app);
        cleanup?.();
    };
    views.set(app,redraw);
    if(!app.document || app._page || app._comp?._tabs) attachInterface(app,kind);
    return redraw;
}
function showEpic(app,draw,selector) {
    const redraw=track(app,draw,selector);
    warmEpic().then(redraw).catch(error=>console.warn(MODULE_ID,'Epic Legacy',error));
}

function wizard(app) {
    mountToggle(app,true);
    if(!game.settings.get(MODULE_ID,'epicLevels')) return;
    for(const icon of app.element.querySelectorAll('.imp-wiz__row .ve-source-category-homebrew--local,.veapp__list-row .ve-source-category-homebrew--local'))
        text(icon.parentElement,v=>v==='epic'?'Epic Legacy · EL-UA':v);
}

export function registerLanguage() {
    game.settings.register(MODULE_ID,setting,{
        scope:'user',config:true,type:String,default:'uk',
        name:'Plutonium · Мова перегляду й імпорту / Import language',
        hint:'UA зберігає переклад під час імпорту з Plutonium та Charactermancer. Перемикання мови не переписує раніше створені документи.',
        choices:{uk:'Українська',en:'English'},
        onChange:()=>{
            language=game.settings.get(MODULE_ID,setting);
            refresh();
        }
    });
    if(!game.modules.get('plutonium')?.active) return;
    Hooks.once('ready',()=>{
        language=game.settings.get(MODULE_ID,setting);
        // 1d20 installs its generic Translate All action during ready.
        queueMicrotask(()=>Hooks.on('getHeaderControlsApplicationV2',monsterControls));
    });
    Hooks.on('srd5e.importComplete',summary=>monsterImported(summary,
        game.settings.get(MODULE_ID,'critfailMode')==='always'?'uk':language));
    Hooks.on('renderChooseImporter',app=>track(app,()=>wizard(app),'.imp-wiz__row')());
    Hooks.on('renderImportList',openImporter);
    Hooks.on('renderTempApplication',app=>screens?.popup(app));
    Hooks.on('closeTempApplication',app=>screens?.disconnect(app));
    Hooks.on('renderActorCharactermancer',async app=>{
        try {
            const {openCharacter}=await import('./character.js');
            if(app.rendered && app.element?.isConnected)
                openCharacter(app,{mountToggle,track,text,getPair,pageData,requestDetails,language:()=>language});
        } catch(error) {console.warn(MODULE_ID,'Charactermancer',error);}
    });
    Hooks.on('renderActorCharactermancerSourceSelector',app=>track(app,()=>wizard(app),'.veapp__list-row')());
    Hooks.on('renderItemSheet5e',app=>{
        if(canRead(app.document)) showEpic(app,()=>sheet(app,app.element));
    });
    for(const name of ['ChooseImporter','ImportList','ActorCharactermancer','ActorCharactermancerSourceSelector','ItemSheet5e'])
        Hooks.on('close'+name,app=>views.get(app)?.disconnect());
}
