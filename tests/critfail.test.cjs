const {test}=require('node:test');
const assert=require('node:assert/strict');
const {spells,subclasses}=require('../scripts/critfail/spells.js');
const {activitiesFor,automated}=require('../scripts/critfail/activities.js');
const {resources,proficiency}=require('../scripts/critfail/epic.js');
const {lookup}=require('../scripts/critfail/import.js');

test('EL-UA contains all spell tiers and all subclass mappings',()=>{
    assert.equal(Object.keys(subclasses).length,92);
    assert.equal(Object.keys(spells).length,70);
    const levels=Object.values(spells).map(x=>x.level);
    assert.deepEqual([0,8,10,11,12].map(l=>levels.filter(x=>x===l).length),[1,1,25,23,20]);
    assert.deepEqual(automated.filter(k=>!Object.values(spells).some(s=>s.key===k)),[]);
});
test('Epic activities never spend regular slots, including repeat and alternative rolls',()=>{
    let n=0;
    for (const {key,level} of Object.values(spells)){
        const acts=Object.values(activitiesFor(key,Math.max(0,level-9),()=>String(++n)));
        assert.ok(acts.length);
        assert.equal(acts.filter(a=>a.consumption.spellSlot).length,level<10?1:0,key);
        for (const a of acts) if(a.type==='save') assert.ok(a.save.ability.length);
    }
    const polar=Object.values(activitiesFor('Polar Ray',0,()=>String(++n)));
    assert.deepEqual(polar.map(a=>a.type),['attack','save']);
    assert.equal(polar[0].damage.parts[0].number,14);
    assert.equal(polar[1].consumption.spellSlot,false);
});
test('Epic levels and class-specific resources follow the book',()=>{
    assert.deepEqual(Array.from({length:10},(_,i)=>proficiency(21+i)),[6,6,7,7,7,7,8,8,8,8]);
    assert.deepEqual(resources('третя еволюція накладання заклять_fantikel'),['1','1','1']);
    assert.deepEqual(resources('кодекс жахіть_fantikel'),['1']);
    assert.equal(resources('накладання епічних заклять_архонт_fantikel_2_fantikel').length,3);
    assert.deepEqual(resources('інше_fantikel'),[]);
});
test('Feature identity includes class, subclass, source and level',()=>{
    const ref=(page,hash,source='PHB')=>lookup({page,hash,source});
    assert.equal(ref('classFeature','rage_barbarian_phb_1_phb').hash,'classfeature|rage|phb|barbarian|phb|||1');
    assert.equal(ref('subclassFeature','frenzy_barbarian_phb_berserker_phb_3_phb').hash,'subclassfeature|frenzy|phb|barbarian|phb|berserker|phb|3');
    assert.equal(ref('spells.html','hellball_fantikel','FantikEL'),undefined);
});

const {sourcePlan,epicUrl}=require('../scripts/critfail/source.js');
const {canRead,label,indexEpic}=require('../scripts/critfail/catalog.js');

test('Toggle changes only the URL owned by the module and is idempotent',()=>{
    const before=Object.freeze(['https://example.org/brew.json']);
    const on=sourcePlan(before,true,false);
    assert.deepEqual(on,{urls:[...before,epicUrl],managed:true});
    assert.deepEqual(sourcePlan(on.urls,true,on.managed),on);
    assert.deepEqual(sourcePlan(on.urls,false,on.managed),{urls:before,managed:false});
    const manual=sourcePlan(on.urls,true,false);
    assert.equal(manual.managed,false);
    assert.deepEqual(sourcePlan(manual.urls,false,false).urls,on.urls);
});

test('Player language does not identify hidden items or bypass document permissions',()=>{
    global.game={user:{isGM:false}};
    try {
        const doc={flags:{plutonium:{page:'spells.html',hash:'anything',source:'FantikEL'}},system:{identified:false},testUserPermission:()=>true};
        assert.equal(canRead(doc),false);
        doc.system.identified=true;
        doc.visible=false;
        assert.equal(canRead(doc),false);
        doc.visible=true;
        doc.testUserPermission=()=>false;
        assert.equal(canRead(doc),false);
        doc.testUserPermission=()=>true;
        assert.equal(canRead(doc),true);
    } finally {delete global.game;}
});

test('Keys stay distinct for Epic sources, including pre-adapter Ukrainian levels',()=>{
    const uk={},en={},builders={};
    for(const k of ['class','subclass','classFeature','subclassFeature','feat','optionalfeature','spell']){
        const feature=k.endsWith('Feature');
        uk[k]=[{name:'УК'+k,source:'FantikEL',page:1,level:feature?1:11}];
        en[k]=[{name:'EN'+k,source:'EpicLegacyCore',page:1,level:feature?21:11}];
        builders[k]=x=>[x.name,x.source,x.level].join('_');
    }
    const {result}=indexEpic(uk,en,builders);
    assert.equal(result.get('classFeature|укclassfeature_epiclegacycoreuk_21').en.name,'ENclassFeature');
    const spell=result.get('spells.html|укspell_fantikel_11');
    assert.equal(label(spell.en,'en'),'ENspell · T2');
    assert.equal(label(spell.uk,'uk'),'УКspell · Епічне коло 2');
    en.spell[0].level=10;
    assert.throws(()=>indexEpic(uk,en,builders),/Unmatched/);
});

test('Language requests ignore malformed Plutonium hashes',()=>{
    assert.equal(lookup({page:'classFeature',source:'PHB',hash:'%c1_phb'}),undefined);
});

test('Standard content stays in its stored language outside the importer',()=>{
    const {translation}=require('../scripts/critfail/catalog.js');
    const doc={flags:{plutonium:{page:'feats.html',hash:'actor_phb',source:'PHB'}}};
    assert.equal(canRead(doc),false);
    assert.equal(translation(doc,'uk'),undefined);
});

test('Language choice is personal and hooks only Plutonium importers, Charactermancer and individual item sheets',()=>{
    const events=[];
    let opt;
    global.game={settings:{register:(id,key,options)=>{if(key==='contentLanguage') opt=options;}},modules:{get:()=>({active:true})}};
    global.Hooks={once:()=>{},on:key=>events.push(key)};
    try {
        require('../scripts/critfail/language.js').registerLanguage();
        assert.equal(opt.scope,'user');
        assert.deepEqual(Object.keys(opt.choices),['uk','en']);
        assert.deepEqual(events.filter(x=>x.startsWith('render')).sort(),
            ['renderActorCharactermancer','renderActorCharactermancerSourceSelector',
             'renderChooseImporter','renderImportList','renderItemSheet5e','renderTempApplication']);
    } finally {delete global.game;delete global.Hooks;}
});
