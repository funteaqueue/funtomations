const {test}=require('node:test');
const assert=require('node:assert/strict');
const {chromium}=require('playwright');
const fs=require('node:fs');
const path=require('node:path');

test('Charactermancer switches previews without rewriting the selected option or losing the native preview',async()=>{
    const browser=await chromium.launch({channel:process.env.PLAYWRIGHT_CHANNEL||'chrome',headless:true});
    try {
        const page=await browser.newPage();
        const source=['language','character'].map(name=>fs.readFileSync(
            path.join(__dirname,'../scripts/critfail/'+name+'.js'),'utf8')
            .replace(/^import .*;\r?\n/gm,'').replace(/\bexport /g,'')).join('\n');
        const result=await page.evaluate(source=>{
            window.epicSources=new Set();
            window.Hooks={on:()=>1,off:()=>{}};
            window.Parser={sourceJsonToAbv:s=>s};
            window.UrlUtil={URL_TO_HASH_BUILDER:{feat:()=> 'actor_phb'}};
            window.previewHTML=r=>'<span>'+r.name+'</span>';
            const api=new Function(source+';return {text,openCharacter,requestDetails};')();
            const el=document.createElement('section');
            document.body.append(el);
            el.innerHTML='<div class="ve-ui-sel2__wrp"><input class="ve-ui-sel2__ipt-display" value="Actor [PHB]"><input class="ve-ui-sel2__ipt-search"><div class="ve-ui-sel2__disp-option">Actor [PHB]</div><div class="ve-ui-sel2__disp-option ve-hidden">Alert</div></div><table class="ve-stats"><tbody><tr><th data-page="feats.html" data-hash="actor_phb">Actor</th></tr></tbody></table>';
            const original=el.querySelector('th');
            const feat=Object.freeze({name:'Actor',source:'PHB'});
            const app={element:el,_comp:{_tabs:[{name:'Feats',wrpTab:el}],_data:{feat:[feat]}}};
            let lang='uk',draw,cleanup;
            api.openCharacter(app,{text:api.text,requestDetails:api.requestDetails,language:()=>lang,mountToggle(){},
                track:(app,fn,sel,dispose)=>{cleanup=dispose;return draw=fn;},
                pageData:new Map([['feats',{}]]),getPair:()=>({uk:{name:'Актор'}})});
            const read=()=>[el.querySelector('input').value,el.querySelector('table').textContent];
            const uk=read();
            const search=el.querySelector('.ve-ui-sel2__ipt-search');
            search.value='актор';
            search.dispatchEvent(new Event('input',{bubbles:true}));
            const hidden=el.querySelector('.ve-hidden');
            const filtered=hidden.style.display==='none';
            lang='en'; draw();
            cleanup();
            return {uk,en:read(),native:el.querySelector('th')===original,filtered,
                cleared:hidden.classList.contains('ve-hidden')&&!hidden.style.display,name:feat.name};
        },source);
        assert.deepEqual(result,{uk:['Актор [PHB]','Актор'],en:['Actor [PHB]','Actor'],native:true,filtered:true,cleared:true,name:'Actor'});
    } finally {await browser.close();}
});

test('Plutonium 3.20 and 3.19 use stable data indexes even for a filtered list',()=>{
    const {listIndex}=require('../scripts/critfail/import.js');
    const data=['Actor','Arathi Heritage','Epic Multiclassing'];
    const filtered=[{getId:()=>2},{getId:()=>0},{ix:1},{ix:0}];
    assert.deepEqual(filtered.map(row=>data[listIndex(row)]),[data[2],data[0],data[1],data[0]]);
});

test('Feat search modal uses source records for translated names and keeps the original selection',async()=>{
    const browser=await chromium.launch({channel:process.env.PLAYWRIGHT_CHANNEL||'chrome',headless:true});
    try {
        const page=await browser.newPage();
        const source=['language','character'].map(name=>fs.readFileSync(path.join(__dirname,'../scripts/critfail/'+name+'.js'),'utf8')
            .replace(/^import .*;\r?\n/gm,'').replace(/\bexport /g,'')).join('\n');
        const indexFn=require('../scripts/critfail/import.js').listIndex.toString();
        const result=await page.evaluate(async({source,indexFn})=>{
            window.epicSources=new Set();
            const hooks={};
            window.Hooks={on:(k,fn)=>hooks[k]=fn,off:()=>{}};
            window.Parser={sourceJsonToAbv:s=>s};
            window.UrlUtil={URL_TO_HASH_BUILDER:{feat:x=>x.hash}};
            const {text,openCharacter}=new Function(indexFn+'\n'+source+';return {text,openCharacter};')();
            const root=document.createElement('main'),popup=document.createElement('section');
            document.body.append(root,popup);
            root.innerHTML='<a data-vet-page="feats.html" data-vet-hash="actor_xphb">Actor</a>';
            const data=[{name:'Actor',source:'XPHB',hash:'actor_xphb'},{name:'Arathi Heritage',source:'WoW',hash:'arathi%20heritage_wow'}];
            const items=[1,0].map(id=>{
                const row=document.createElement('div');
                row.innerHTML='<div class="ve-lst__wrp-cells"><input type="radio"><div>+</div><div>'+data[id].name+'</div></div>';
                popup.append(row);
                return {_ele:row,getId:()=>id,values:{},name:data[id].name,_mutRegenSearchText(){}};
            });
            items[1]._ele.querySelector('input').checked=true;
            const modal={_list:{items,visibleItems:items},_allData:data};
            const app={element:root,_comp:{_tabs:[{name:'Abilities',wrpTab:root}],_data:{feat:data},_compFeat:{_modalFilterFeats:modal}}};
            let lang='uk';
            const paints=[];
            openCharacter(app,{text,getPair:e=>({uk:{name:e.source==='WoW'?'Спадщина Араті':'Актор'}}),
                pageData:new Map([['feats',{}],['races',{}],['backgrounds',{}]]),mountToggle(){},language:()=>lang,
                track:(app,draw)=>{paints.push(draw);return draw;}});
            hooks.renderTempApplication({element:popup,rendered:true});
            await new Promise(resolve=>requestAnimationFrame(resolve));
            const read=()=>[...items.map(i=>i._ele.querySelector('.ve-lst__wrp-cells').lastChild.textContent),root.textContent];
            const uk=read();
            lang='en';paints.forEach(fn=>fn());
            return [uk,read(),items[1]._ele.querySelector('input').checked,items[1].values.fantikLocale,data[0].name];
        },{source,indexFn});
        assert.deepEqual(result,[['Спадщина Араті','Актор','Актор'],['Arathi Heritage','Actor','Actor'],true,'Актор','Actor']);
    } finally {await browser.close();}
});

test('Old Epic Legacy labels update only on matching display nodes and leave the original item intact',async()=>{
    const browser=await chromium.launch({channel:process.env.PLAYWRIGHT_CHANNEL||'chrome',headless:true});
    try {
        const page=await browser.newPage();
        const source=fs.readFileSync(path.join(__dirname,'../scripts/critfail/legacy-circles.js'),'utf8')
            .replace(/^import .*;\r?\n/gm,'').replace(/\bexport /g,'');
        const actual=await page.evaluate(source=>{
            const mid='fantik-automations';
            const {legacySheet,legacyCircle}=new Function('MODULE_ID',source+';return {legacySheet,legacyCircle};')(mid);
            const el=document.createElement('div');
            el.innerHTML='<li data-item-id="epic"><a>Транслокація · Щ1</a><span>На вищих щаблях</span><span contenteditable="true">Щабель 1</span></li><li data-item-id="other">Щабель 1</li>';
            const item={name:'Транслокація · Щ1',flags:{[mid]:{epic:{tier:1}}}};
            const items=[item];
            items.get=id=>id==='epic'?item:null;
            const app={actor:{items},element:el};
            legacySheet(app);
            legacySheet(app);
            return [el.querySelector('a').textContent,...Array.from(el.querySelectorAll('span,li:last-child'),e=>e.textContent),item.name,legacyCircle('закляття 2-го щабля')];
        },source);
        assert.deepEqual(actual,['Транслокація · Епічне коло 1','На вищих епічних колах','Щабель 1','Щабель 1','Транслокація · Щ1','закляття 2-го епічного кола']);
    } finally {await browser.close();}
});
