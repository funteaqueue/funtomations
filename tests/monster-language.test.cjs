const {test}=require('node:test');
const assert=require('node:assert/strict');
const {monsterImported,monsterControls,setMonsterLanguage,swapFields,featureFor}=require('../scripts/critfail/monster.js');
const mid='fantik-automations',hash='giant%20insect_xphb';
const pl={page:'bestiary.html',source:'XPHB',hash};
const entry={name:'Giant Insect',source:'XPHB',action:[{name:'Jab'}],trait:[{name:'Spider Climb'}]};
const details={action:[{name:'Укол'}],trait:[{name:'Павуковий хід'}]};
const local=(lang,fields)=>({[mid]:{monsterLocale:{hash,lang,fields}}});
function apply(doc,update){
    for(const [k,value] of Object.entries(update)){
        const path=k.split('.'),last=path.pop();
        const dst=path.reduce((obj,part)=>obj[part]??={},doc);
        if(last.startsWith('-='))delete dst[last.slice(2)];
        else dst[last]=structuredClone(value);
    }
}
function fixture(){
    const item={id:'a',name:'Jab',flags:{plutonium:{page:'monsterAction',source:'XPHB',hash:'jab_giant%20insect_xphb_xphb'}},
        system:{description:{value:'<p>Attack</p>'},activities:{aaaaaaaaaaaaaaaa:{name:'Jab',damage:{parts:['1d6']}}},uses:{spent:2}}};
    return {id:'abc',documentName:'Actor',type:'npc',name:'Giant Insect',items:[item],isOwner:true,prototypeToken:{name:'Giant Insect'},
        system:{details:{alignment:'Unaligned',biography:{value:'GM notes'}},attributes:{hp:{value:25}}},
        flags:{plutonium:{...pl}},async update(patch){apply(this,patch)},
        async updateEmbeddedDocuments(type,list){
            assert.equal(type,'Item');
            for(const p of list)apply(this.items.find(i=>i.id===p._id),p);
        }};
}
function setup(t,actor){
    global.game={actors:new Map([[actor.id,actor]]),settings:{get:()=> 'links'},packs:new Map()};
    global.Renderer={stripTags:x=>x};
    global.fetch=async url=>({ok:true,json:async()=>url.endsWith('bestiary.json')?
        {[hash]:{name:'Гігантська комаха',details:'monsterabcdefghijklmnop'}}:{[hash]:details}});
    const fetch=setup.fetch;
    t.after(()=>{delete global.game;delete global.Renderer;global.fetch=fetch;});
}
setup.fetch=global.fetch;
const summary=actor=>({status:Symbol('taskExitComplete'),entity:entry,imported:[{document:actor}]});

test('Importer language persists to NPC, token and existing action, preserving per-language edits',async t=>{
    const actor=fixture();setup(t,actor);
    const item=actor.items[0];
    await monsterImported(summary(actor),'en');
    assert.equal(actor.name,'Giant Insect');
    await monsterImported(summary(actor),'uk');
    assert.equal(actor.name,'Гігантська комаха');
    assert.equal(actor.prototypeToken.name,actor.name);
    assert.equal(actor.system.details.alignment,'Без світогляду');
    assert.equal(item.name,'Укол');
    assert.equal(item.flags[mid].critfail.nameEn,'Jab');
    assert.equal(item.system.activities.aaaaaaaaaaaaaaaa.name,'Укол');
    const controls=[{action:'foo'},{action:'1d20-ua-plutonium-all'}];
    monsterControls({document:actor},controls);
    assert.deepEqual(controls.map(c=>c.action),['foo','fantikMonsterLanguage']);
    assert.match(controls[1].label,/EN/);
    actor.name='Комаха майстра';
    global.fetch=async()=>{throw Error('Switch should work offline')};
    await controls[1].onClick();
    assert.equal(actor.name,'Giant Insect');
    assert.equal(item.name,'Jab');
    item.name='GM attack';
    monsterControls({document:actor},controls);
    assert.match(controls[1].label,/UA/);
    await controls[1].onClick();
    assert.equal(actor.name,'Комаха майстра');
    assert.equal(item.name,'Укол');
    await setMonsterLanguage(actor,'en');
    assert.equal(item.name,'GM attack');
    assert.equal(actor.system.attributes.hp.value,25);
    assert.equal(actor.system.details.biography.value,'GM notes');
    assert.equal(item.system.uses.spent,2);
    assert.deepEqual(item.system.activities.aaaaaaaaaaaaaaaa.damage.parts,['1d6']);
});
test('Monster import ignores other actors, temp docs, blocked packs, duplicate skips and disabled mode',async t=>{
    const actor=fixture();setup(t,actor);
    for(const testActor of [{...actor},{...actor,type:'character'},{...actor,isOwner:false},{...actor,pack:'locked'}]){
        game.packs.set('locked',{locked:true});
        await monsterImported(summary(testActor),'uk');
        assert.equal(testActor.name,'Giant Insect');
    }
    for(const patch of [{type:'character'},{isOwner:false},{flags:{}},{pack:'locked'}]){
        const controls=[{action:'1d20-ua-plutonium-all'}];
        monsterControls({document:{...actor,...patch}},controls);
        assert.equal(controls[0].action,'1d20-ua-plutonium-all');
    }
    await monsterImported({...summary(actor),status:Symbol('taskExitSkippedDuplicate')},'uk');
    game.settings.get=()=> 'off';
    await monsterImported(summary(actor),'uk');
    assert.equal(actor.flags[mid],undefined);
    assert.equal(actor.items[0].name,'Jab');
});
test('Reimport takes a fresh snapshot rather than restoring stale text',async t=>{
    const actor=fixture();setup(t,actor);
    Object.assign(actor.flags,local('uk',[['name','Old name']]));
    await monsterImported({...summary(actor),status:Symbol('taskExitCompleteOverwriteDuplicate')},'uk');
    assert.equal(actor.name,'Гігантська комаха');
    await setMonsterLanguage(actor,'en');
    assert.equal(actor.name,'Giant Insect');
});
test('Edited descriptions round trip exactly and only approved text paths may be written',()=>{
    const actor=fixture(),item=actor.items[0];
    const key='system.description.value';
    Object.assign(item.flags,local('en',[[key,'<p>Укол</p>'],['system.uses.spent','4'],['system.activities.aaaaaaaaaaaaaaaa.damage','bad']]));
    const uk=swapFields(item,hash,'uk',{},true);
    assert.equal(uk.update[key],'<p>Укол</p>');
    assert.equal(uk.update['system.uses.spent'],undefined);
    assert.equal(uk.update['system.activities.aaaaaaaaaaaaaaaa.damage'],undefined);
    apply(item,uk.update);item.system.description.value='Мій опис';
    apply(item,swapFields(item,hash,'en',{},true).update);
    assert.equal(item.system.description.value,'<p>Attack</p>');
    apply(item,swapFields(item,hash,'uk',{},true).update);
    assert.equal(item.system.description.value,'Мій опис');
});
test('Feature mapping checks the parent and handles split melee and ranged items',t=>{
    const actor=fixture();setup(t,actor);
    const item=actor.items[0];
    item.flags.plutonium.hash='jab_other_xphb_xphb';
    assert.equal(featureFor(item,entry,details),undefined);
    item.flags.plutonium.hash='jab%20(ranged)_giant%20insect_xphb_xphb';
    assert.equal(featureFor(item,entry,details).local.name,'Укол (дальня атака)');
});
test('Actor write failure restores original embedded item text',async t=>{
    const actor=fixture();setup(t,actor);
    actor.update=async()=>{throw Error('Write failed')};
    await assert.rejects(setMonsterLanguage(actor,'uk',entry),/Write failed/);
    assert.equal(actor.items[0].name,'Jab');
    assert.equal(actor.items[0].flags[mid].monsterLocale,undefined);
});
