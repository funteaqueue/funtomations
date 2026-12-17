const {test}=require('node:test');
const assert=require('node:assert/strict');
const {translate}=require('../scripts/critfail/interface.js');
const {chromium}=require('playwright');
const fs=require('node:fs');
const path=require('node:path');

test('Importer UI translates controls before interpreting class or spell names',()=>{
    assert.equal(translate('Import Wizard'),'Майстер імпорту');
    assert.equal(translate('3: Configure and Import Feats'),'3: Налаштуйте імпорт · Риси');
    assert.equal(translate('Import to Compendium'),'До компендіуму');
    assert.equal(translate('Class: Wizard'),'Клас: Чарівник');
    assert.equal(translate('Common','item'),'Звичайний');
    assert.equal(translate('Common','language'),'Загальна');
    assert.equal(translate('Self (Area)'),'На себе (область)');
    assert.equal(translate('Level 1 Evocation'),'Рівень 1 · Втілення');
    assert.equal(translate('Evocation Cantrip'),'Замовляння · Втілення');
});
test('Computed captions preserve quantities, prerequisites, ritual status and level context',()=>{
    assert.equal(translate('Lvl 4 + Str 13+/Dex 13+'),'Рів. 4 + Сил 13+/Спр 13+');
    assert.equal(translate('Int/Wis/Cha +1'),'Інт/Мдр/Хар +1');
    assert.equal(translate('12th level','spell'),'Епічне коло 3');
    assert.equal(translate('Tier 1','spell'),'Епічне коло 1');
    assert.equal(translate('Level 11','spell'),'Епічне коло 2');
    assert.equal(translate('12th level'),'12-й рівень');
    assert.equal(translate('1st (rit.)','spell'),'1-й (рит.)');
    assert.equal(translate('Cantrips learned: 1/3'),'Вивчено замовлянь: 1/3');
    assert.equal(translate('24 Hr.'),'24 год');
    assert.equal(translate('2,000 GP'),'2,000 зм');
    assert.equal(translate('150 feet'),'150 фт');
    assert.equal(translate('Wisdom Save'),'Рятівний кидок Мудрості');
    assert.equal(translate("PHB'24"),"PHB'24");
});
test('Scoped UI follows native counter changes without translating entry names or changing choices',async()=>{
    const browser=await chromium.launch({channel:process.env.PLAYWRIGHT_CHANNEL||'chrome',headless:true});
    try {
        const page=await browser.newPage();
        const source=['terms','interface'].map(name=>fs.readFileSync(path.join(__dirname,'../scripts/critfail/'+name+'.js'),'utf8')
            .replace(/^import .*;\r?\n/gm,'').replace(/\bexport /g,'')).join('\n');
        const result=await page.evaluate(async source=>{
            const {connect,disconnect,refreshInterface}=new Function(source+';return {connect,disconnect,refreshInterface};')();
            document.body.innerHTML='<aside>Filter</aside><main><div>Prepared: 1/4</div><input type="search" placeholder="Search..." value="Wizard"><select><option selected value="spell">Spell</option></select><label class="veapp__list-row-inner--lazy"><input checked type="checkbox"><div></div><span>Actor</span><span>Lvl 21, Special</span></label></main>';
            const root=document.querySelector('main'), app={element:root,_page:'feats.html'};
            let lang='uk';
            const wait=()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
            const read=()=>[root.firstChild.textContent,root.querySelector('input').placeholder,root.querySelector('select').value,root.querySelector('option').textContent,root.querySelector('span').textContent,root.querySelector('label input').checked];
            connect(app,{language:()=>lang});
            await wait();
            const before=read();
            root.append(document.createComment('lazy list anchor'));
            root.firstChild.firstChild.data='Prepared: 2/4';
            await wait();
            const after=read();
            lang='en';refreshInterface();await wait();
            const en=read();
            disconnect(app);
            return [before,after,en,document.querySelector('aside').textContent,root.querySelector('input').value];
        },source);
        assert.deepEqual(result,[
            ['Підготовлено: 1/4','Пошук…','spell','Закляття','Actor',true],
            ['Підготовлено: 2/4','Пошук…','spell','Закляття','Actor',true],
            ['Prepared: 2/4','Search...','spell','Spell','Actor',true],'Filter','Wizard']);
    } finally {await browser.close();}
});

function previewCode(){
    return ['import','catalog'].map(name=>fs.readFileSync(path.join(__dirname,'../scripts/critfail/'+name+'.js'),'utf8')
        .replace(/^import .*;\r?\n/gm,'').replace(/^export \{.*\};\r?\n/gm,'').replace(/\bexport /g,'')).join('\n');
}

test('Item previews retain Plutonium layout and use only matching original dice',async()=>{
    assert.equal(translate('Weapon (','preview'),'Зброя (');
    assert.equal(translate('Minor Tier','preview'),'Малий ранг');
    const browser=await chromium.launch({channel:process.env.PLAYWRIGHT_CHANNEL||'chrome',headless:true});
    try{
        const tab=await browser.newPage();
        const result=await tab.evaluate(code=>{
            const {previewHTML,bindPreviewRolls,cleanMarkup}=new Function('epicUrl','syncSource','ensureEpic',
                code+';return {previewHTML,bindPreviewRolls,cleanMarkup};')();
            const raw={name:'+1 Yklwa',baseItem:'yklwa|toa',_fullEntries:['Original']};
            const note='{@note {@item Yklwa|ToA|Базовий предмет} описано у виданні.}';
            const record={standard:true,kind:'item',raw,name:'+1 Іклва',entries:['Бонус +1',note]};
            const original=document.createElement('div'),box=document.createElement('div');
            original.innerHTML='<span class="ve-roller render-roller">1d8</span>';
            original.firstChild.dataset.packedDice=JSON.stringify({toRoll:'1d8',subType:'damage'});
            const dice=original.innerHTML.replace('1d8&quot;','9d8&quot;');
            window.Renderer={item:{getCompactRenderedString(item){
                return '<tr><th colspan="6" onclick="bad()"><div class="ve-split-v-end rogue">'+item.name+
                    '<a class="ve-stats__h-source-abbreviation ve-source__XDMG">DMG</a></div></th></tr>'+
                    '<tr><td class="ve-text-right">'+dice+'<span class="ve-roller render-roller">2d6</span></td></tr>'+
                    '<tr><td><i class="ve-muted">'+item.entries[0]+'</i></td></tr>';
            }}};
            const html=previewHTML(record,'uk');
            box.innerHTML=html;
            bindPreviewRolls(box,original);
            return {html,note,record,first:box.querySelector('i').textContent,
                layout:!!box.querySelector('table.ve-w-100.ve-stats .ve-split-v-end .ve-source__XDMG'),
                rolls:[...box.querySelectorAll('.ve-text-right .render-roller')].map(el=>JSON.parse(el.dataset.packedDice)),
                saved:cleanMarkup(original.innerHTML)};
        },previewCode());
        assert.equal(result.layout,true);
        assert.match(result.html,/\+1 Іклва/);
        assert.doesNotMatch(result.html,/onclick|rogue|data-packed-dice|\[\[\/r/);
        assert.deepEqual(result.rolls,[{toRoll:'1d8',subType:'damage'}]);
        assert.equal(result.first,result.note);
        assert.equal(result.record.entries[0],'Бонус +1');
        assert.deepEqual(result.record.raw._fullEntries,['Original']);
        assert.equal(result.saved,'[[/r 1d8]]{1d8}');
    }finally{await browser.close();}
});

test('Monster preview uses translated stat block sections without altering importer data',async()=>{
    const browser=await chromium.launch({channel:process.env.PLAYWRIGHT_CHANNEL||'chrome',headless:true});
    try {
        const tab=await browser.newPage();
        const code=previewCode();
        const result=await tab.evaluate(code=>{
            const preview=new Function('epicUrl','syncSource','ensureEpic',code+';return previewHTML;')();
            const raw={name:'Giant Insect',source:'XPHB',hp:{special:'30 + 10'},trait:[{name:'Spider Climb'}],action:[{name:'Jab'},{name:'Web Bolt'}]};
            const record={standard:true,kind:'monster',name:'Гігантська комаха',raw,details:'monsterabcdefghijklmnop'};
            const pending=preview(record,'uk');
            record.sections={trait:[{name:'Павуковий хід'},{name:'Extra'}],action:[{name:'Укол'}],reaction:[{name:'Extra'}],hp:{special:'0'}};
            let data;
            window.Renderer={monster:{getCompactRenderedString(mon){
                data=mon;
                return '<tr><td class="ve-stats__name" onclick="nope()">'+mon.name+'<span data-packed-dice="{}">1d6</span></td></tr>';
            }}};
            const html=preview(record,'uk');
            return {data,raw,html,pending};
        },code);
        assert.equal(result.pending,undefined);
        assert.equal(result.raw.name,'Giant Insect');
        assert.equal(result.raw.trait[0].name,'Spider Climb');
        assert.equal(result.data.hp.special,'30 + 10');
        assert.deepEqual(result.data.trait,[{name:'Павуковий хід'}]);
        assert.deepEqual(result.data.action,[{name:'Укол'},{name:'Web Bolt'}]);
        assert.equal(result.data.reaction,undefined);
        assert.match(result.html,/Гігантська комаха/);
        assert.match(result.html,/1d6/);
        assert.doesNotMatch(result.html,/onclick|data-packed-dice/);
    }finally{await browser.close();}
});

test('Monster-specific computed labels keep values and scope',()=>{
    assert.equal(translate("11 + the spell's level",'monster'),'11 + коло закляття');
    assert.equal(translate('Large Beast, Unaligned','monster'),'Великий звір, без світогляду');
    assert.equal(translate('40 ft., Climb 40 ft., Fly 40 ft. (Wasp only)','monster'),'40 фт., лазіння 40 фт., політ 40 фт. (лише оса)');
    assert.equal(translate('Constitution Saving Throw:','monster'),'Рятівний кидок Статури:');
    assert.equal(translate("11 + the spell's level","spell"),"11 + the spell's level");
});

test('Compact previews share Plutonium layout, preserve scaling rolls and restore native Charactermancer rows',async()=>{
    const browser=await chromium.launch({channel:process.env.PLAYWRIGHT_CHANNEL||'chrome',headless:true});
    try{
        const tab=await browser.newPage();
        const character=fs.readFileSync(path.join(__dirname,'../scripts/critfail/character.js'),'utf8')
            .replace(/^import .*;\r?\n/gm,'').replace(/\bexport /g,'');
        const result=await tab.evaluate(code=>{
            const {previewHTML,preview}=new Function('epicUrl','syncSource','ensureEpic',
                code+';return {previewHTML,preview};}')();
            const spell={name:'Fireball',source:'PHB',entries:['Original']};
            const record={standard:true,raw:spell,kind:'spell',name:'Вогняна куля',entries:['Опис']};
            const renderer={getCompactRenderedString(data){
                return '<tr><th class="ve-stats__th-name"><div class="ve-split-v-end">'+data.name+'</div></th></tr>'+
                    '<tr><td><div class="ve-flex w100"><div class="ve-grow ve-min-w-25">'+
                    '<span class="ve-roller render-roller" onclick="bad()" data-packed-dice="bad">1d6</span>'+
                    '</div></div><ul class="ve-rd__list"><li>'+data.entries[0]+'</li></ul></td></tr>';
            }};
            const kinds=['spell','feat','optionalfeature','race','background','charoption','reward','classFeature','subclassFeature'];
            window.Renderer=Object.fromEntries(kinds.map(k=>[k,renderer]));
            Renderer.hover={getGenericCompactRenderedString:renderer.getCompactRenderedString};
            const bad=kinds.filter(kind=>{
                const html=previewHTML({...record,kind},'uk');
                return !html?.includes('ve-w-100 ve-stats')||!html.includes('ve-rd__list')||
                    !html.includes('ve-grow ve-min-w-25')||/onclick|data-packed-dice|\[\[\/r/.test(html);
            });
            const table=document.createElement('table');
            table.className='ve-stats';
            table.innerHTML=renderer.getCompactRenderedString(spell);
            const original=table.tBodies[0];
            const roll={toRoll:'8d6',displayText:'1d6',prompt:{options:{3:'',4:'1d6'}}};
            original.querySelector('span').dataset.packedDice=JSON.stringify(roll);
            preview(table,record,'uk');
            const local=table.querySelector('.fantik-mancer-preview');
            const layout=local.rows.length===2&&!local.querySelector('table')&&local.textContent.includes('Вогняна куля');
            const packed=local.querySelector('.render-roller').dataset.packedDice;
            preview(table,undefined,'en');
            return {bad,layout,sameRoll:JSON.stringify(roll)===packed,restored:original===table.tBodies[0],name:spell.name};
        },previewCode()+'\n{'+character);
        assert.deepEqual(result,{bad:[],layout:true,sameRoll:true,restored:true,name:'Fireball'});
    }finally{await browser.close();}
});

test('Class and subclass summaries translate resolved features without mutating or losing originals',()=>{
    const {classData}=new Function('epicUrl','syncSource','ensureEpic',previewCode()+';return {classData};')();
    for(const kind of ['class','subclass']){
        const key=kind+'Features';
        const feature={name:'Arcane Recovery',entries:['Original'],level:1};
        const other={name:'Other',entries:['Fallback'],level:2};
        const raw={name:'Wizard',[key]:[[feature],[other]]};
        const record={standard:true,kind,raw,name:'Чарівник'};
        const translated=classData(record,'uk',(r,page)=>{
            assert.equal(page,kind+'Feature');
            if(r===feature)return {uk:{name:'Містичне відновлення',entries:['Переклад']}};
        });
        assert.deepEqual(translated[key],[{name:'Містичне відновлення',entries:['Переклад'],level:1},other]);
        assert.equal(raw[key][0][0].name,'Arcane Recovery');
        assert.equal(raw.name,'Wizard');
    }
});
