const {test}=require('node:test');
const assert=require('node:assert/strict');
const {deriveSlots,pactSlots}=require('../scripts/critfail/epic.js');
const {progression,available}=require('../scripts/critfail/choices.js');
const source='FantikEL';
const builder=(name,type='feat',levels)=>({type,name,system:{levels},
    flags:{plutonium:{page:type==='class'?'classes.html':'optionalfeatures.html',source,hash:encodeURIComponent(name)+'_fantikel'}}});
const cls=builder('Володар','class',2);
const boon=builder('Пакт фоліанта'),codex=builder('Кодекс жахіть');
const inv=(name,level)=>({name,prerequisite:[{level:{level}}]});
const spell=(name,level)=>({name,level,classes:{fromClassList:[{name:'Володар',source}]}});
const book={classes:[{name:'Володар'}],feats:[{name:'Бездоганне здоров’я'}],boons:[{name:'Пакт фоліанта'}],
    invocations:[inv('Кодекс жахіть',22),inv('Вищий кодекс жахіть',24)],
    spells:[spell('Транслокація',10),spell('Антимагічний промінь',10),spell('Буря мук',11)]};

test('A GM-granted Overlord 2 gets its own choices, independent of 12 + 8 + 2 other levels',()=>{
    const items=[12,8,2].map(levels=>({type:'class',system:{levels}}));
    items.push(cls,builder('Епічна риса'),builder('Примус'),builder('Епічний дар пакту'));
    const initial=available(items,book);
    assert.deepEqual([initial.feat.length,initial.boon.length,initial.optionalfeature.length,initial.spell.length],[1,1,1,0]);
    items.push(boon,codex,builder('Бездоганне здоров’я'));
    const granted=available(items,book);
    assert.deepEqual([granted.feat.length,granted.boon.length,granted.optionalfeature.length,granted.spell.length],[0,0,0,2]);
    const trans=builder('Транслокація','spell');
    trans.name+=' · Щ1';
    items.push(trans);
    assert.deepEqual(available(items,book).spell.map(x=>x.name),['Антимагічний промінь']);
    items.push(builder('Антимагічний промінь','spell'));
    assert.equal(available(items,book).spell.length,0);
});
test('Overlord pact, codices, spent legacy tracker, duplicates and manual entries',()=>{
    assert.deepEqual(deriveSlots([cls],[]).max,[0,0,0]);
    assert.equal(deriveSlots([cls],[builder('Епічний дар пакту')]).pact,undefined);
    assert.deepEqual(deriveSlots([cls],[boon]).pact,{max:5,level:6});
    assert.deepEqual(deriveSlots([cls],[{type:'feat',name:'Pact of the Tome'}]).pact,{max:5,level:6});
    assert.equal(deriveSlots([builder('Архонт','class',2)],[boon]).pact,undefined);
    assert.deepEqual(deriveSlots([cls],[codex,codex]).max,[1,0,0]);
    assert.deepEqual(deriveSlots([cls],[{type:'feat',name:'Кодекс жахіть'}]).max,[1,0,0]);
    const old=structuredClone(codex);
    old.flags['fantik-automations']={epic:{resources:1}};
    old.system.activities=[{name:'Витратити комірку · щабель 1',uses:{spent:1}}];
    assert.deepEqual(deriveSlots([cls],[old]).spent,[1,0,0]);
    const more=deriveSlots([builder('Володар','class',6)],[codex,builder('Вищий кодекс жахіть'),builder('Найвищий кодекс кошмарів')]);
    assert.deepEqual(more.max,[3,2,1]);
});
test('Progressions are keyed to prestige levels, including tier gates and extra feats',()=>{
    const levels=Array.from({length:10},(_,i)=>i+1);
    assert.deepEqual(levels.map(i=>pactSlots(i).max),[5,5,5,5,6,6,6,6,7,7]);
    assert.deepEqual(levels.map(i=>pactSlots(i).level),[6,6,6,6,7,7,7,8,8,8]);
    const choices=levels.map(i=>progression('Володар',i,new Set()));
    assert.deepEqual(choices.map(c=>c.invocations),[0,1,1,2,2,3,3,4,4,5]);
    assert.deepEqual(choices.map(c=>c.feats),[1,1,1,1,2,2,2,2,3,3]);
    assert.deepEqual(deriveSlots([builder('Архімаг','class',4)],[]).max,[3,1,0]);
    assert.deepEqual(deriveSlots([builder('Архонт','class',6)],[]).max,[3,2,1]);
    assert.equal(available([builder('Володар','class',4)],book).optionalfeature.length,1);
    assert.equal(available([builder('Володар','class',4),codex],book).optionalfeature[0].name,'Вищий кодекс жахіть');
});
