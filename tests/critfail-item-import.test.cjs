const {test}=require('node:test');
const assert=require('node:assert/strict');
const {registerItemImports}=require('../scripts/critfail/import.js');

function setup(t){
    const events={},world=new Map(),actor={type:'character',items:new Map()};
    const settings={critfailMode:'links',contentLanguage:'uk'};
    global.Hooks={on:(name,fn)=>events[name]=fn};
    global.game={settings:{get:(id,k)=>settings[k]},user:{id:'me'},items:world};
    global.ui={notifications:{warn:assert.fail}};
    registerItemImports();
    t.after(()=>{delete global.Hooks;delete global.game;delete global.ui;});
    const files={
        spellsmap:[['zzz','spellspartabcdefghijklmnop']],
        spellspartabcdefghijklmnop:{
            fear_phb:{name:'Страх',material:'біле перо або серце курки'},
            'hypnotic%20pattern_xphb':{name:'Гіпнотичний візерунок',material:{text:'дрібка конфеті'}}
        },
        feats:{actor_phb:{name:'Актор'}},
        classes:{'subclass|chronurgy magic|egw|wizard|phb|||':{name:'Хронургічна магія'}}
    };
    const requests=[];
    t.mock.method(globalThis,'fetch',async url=>{
        const key=new URL(url).pathname.split('/').pop().slice(0,-5);
        requests.push(key);
        return {ok:true,json:async()=>files[key]};
    });
    let id=0;
    function make(name='Fear',hash='fear_phb',page='spells.html',parent=null){
        const doc={documentName:'Item',id:String(++id),name,parent,isOwner:true,
            type:page==='spells.html'?'spell':'feat',flags:{plutonium:{page,hash,source:'PHB'}},
            system:{identifier:hash,level:3,activities:{abcdabcdabcdabcd:{name,damage:'8d6'}}},
            writes:0,updateSource(patch){
                for(const [path,value] of Object.entries(patch)){
                    const parts=path.split('.');
                    let target=this;
                    for(const key of parts.slice(0,-1))target=target[key]??={};
                    target[parts.at(-1)]=value;
                }
            },
            async update(patch){this.writes++;this.updateSource(patch);return this;}
        };
        Object.defineProperty(doc,'_source',{get:()=>doc});
        (parent?.items??world).set(doc.id,doc);
        return doc;
    }
    function complete(doc,status='taskExitComplete',isExisting=false){
        const result=doc.parent?{embeddedDocument:doc}:{document:doc};
        return events['srd5e.importComplete']({status:Symbol(status),imported:[{...result,isExisting}]});
    }
    return {events,settings,world,actor,make,complete,requests};
}

test('Default UA translates world imports even without opening previews, and preserves mechanical data',async t=>{
    const {make,complete,requests}=setup(t);
    const fear=make(),pattern=make('Hypnotic Pattern','hypnotic%20pattern_xphb');
    await Promise.all([complete(fear),complete(pattern),complete(fear)]);
    assert.deepEqual([fear.name,pattern.name],['Страх','Гіпнотичний візерунок']);
    assert.equal(pattern.system.materials.value,'дрібка конфеті');
    assert.equal(fear.flags['fantik-automations'].critfail.nameEn,'Fear');
    assert.deepEqual(fear.system.activities.abcdabcdabcdabcd,{name:'Страх',damage:'8d6'});
    assert.equal(fear.system.level,3);
    assert.equal(fear.system.identifier,'fear_phb');
    assert.deepEqual([fear.writes,pattern.writes],[1,1]);
    assert.deepEqual(requests,['spellsmap','spellspartabcdefghijklmnop']);
});

test('Charactermancer handles actor-only results, combined hooks, cached items and subclass names',async t=>{
    const {events,make,actor,complete}=setup(t);
    const first=make('Actor','actor_phb','feats.html',actor),opts={};
    events.preCreateItem(first,{},opts);
    await Promise.all([events.createItem(first,opts,'me'),complete(first)]);
    assert.equal(first.name,'Актор');
    assert.equal(first.writes,1);
    const next=make('Actor','actor_phb','feats.html',actor);
    events.preCreateItem(next,{},{});
    assert.equal(next.name,'Актор');
    await complete(next);
    assert.equal(next.writes,0);
    const sub=make('Chronurgy Magic','wizard_phb,state:sub_chronurgy_egw=b1','classes.html',actor);
    const op={};
    events.preCreateItem(sub,{},op);
    await events.createItem(sub,op,'other');
    assert.equal(sub.writes,0);
    await events.createItem(sub,op,'me');
    assert.equal(sub.name,'Хронургічна магія');
});

test('EN, disabled translation, skipped duplicates, temporary documents and manual recovery',async t=>{
    const {settings,make,complete,events,world}=setup(t);
    const doc=make();
    settings.contentLanguage='en';
    await complete(doc);
    settings.contentLanguage='uk';
    settings.critfailMode='off';
    await complete(doc);
    settings.critfailMode='links';
    await complete(doc,'taskExitSkippedDuplicate',true);
    await complete(doc,'taskExitCancelled');
    await complete(doc,'taskExitComplete',true);
    const temp=make();world.delete(temp.id);
    await complete(temp);
    assert.equal(temp.writes,0);
    assert.equal(doc.writes,0);
    const controls=[];
    events.getHeaderControlsApplicationV2({document:doc},controls);
    await controls[0].onClick();
    assert.equal(doc.name,'Страх');
    doc.name='Fear';
    await complete(doc,'taskExitCompleteOverwrite',true);
    assert.equal(doc.name,'Страх');
    assert.equal(doc.writes,2);
});
