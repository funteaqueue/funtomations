const {test}=require('node:test');
const assert=require('node:assert/strict');
const {loadRecord,listPack,pack,critfail}=require('../scripts/critfail/import.js');

function mockFiles(t,files){
    const requests=[];
    t.mock.method(globalThis,'fetch',async url=>{
        const name=new URL(url).pathname.split('/').at(-1).slice(0,-5);
        requests.push(name);
        const json=files[name];
        return {ok:!!json,status:json?200:404,json:async()=>json};
    });
    return requests;
}

test('Search and direct import read separate resources and share concurrent requests',async t=>{
    const file='spellspartabcdefghijklmnop';
    const record={name:'Вогняна куля',material:{text:'Кулька'},entries:['Текст'],higher:['Вище коло']};
    const ref={page:'spells',hash:'fireball_phb'};
    const files={spellsnames:{[ref.hash]:{name:record.name}},spellsmap:[['phb|fireball_phb',file]],
        [file]:{[ref.hash]:record},feats:{actor_phb:{name:'Актор'}}};
    const calls=mockFiles(t,files);
    const list=await listPack(ref.page);
    assert.deepEqual(calls,['spellsnames']);
    assert.deepEqual(list[ref.hash],{name:record.name});
    const batch=await Promise.all(Array.from({length:20},()=>loadRecord(ref)));
    assert.ok(batch.every(value=>value===record));
    assert.deepEqual(calls,['spellsnames','spellsmap',file]);
    assert.equal(await loadRecord({...ref,hash:'missing_zzz'}),undefined);
    assert.equal((await loadRecord({page:'feats',hash:'actor_phb'})).name,'Актор');
    assert.equal(list[ref.hash].entries,undefined);
    await assert.rejects(pack('spellspart../anything'));
});

test('Direct item translation skips names, retries failures, and evicts old chunks',async t=>{
    const files={itemsmap:[]};
    for(let n=0;n<15;n++){
        const key='thing'+String(n).padStart(2,'0')+'_dmg';
        const file='itemspart'+String.fromCharCode(97+n).repeat(16);
        files.itemsmap.push(['dmg|'+key,file]);
        files[file]={[key]:{name:'Предмет '+n}};
    }
    const calls=mockFiles(t,files);
    const ref=n=>({page:'items',hash:'thing'+String(n).padStart(2,'0')+'_dmg'});
    const first=files.itemsmap[0][1],data=files[first];
    delete files[first];
    await assert.rejects(loadRecord(ref(0)),/404/);
    files[first]=data;
    const update=await critfail.apply({documentName:'Item',name:'Thing',flags:{plutonium:{
        hash:ref(0).hash,source:'DMG',page:'items.html'}},update:async patch=>patch});
    assert.equal(update.name,'Предмет 0');
    assert.equal(update['flags.fantik-automations.critfail.nameEn'],'Thing');
    assert.deepEqual(calls,['itemsmap',first,first]);
    for(let n=1;n<12;n++)assert.equal((await loadRecord(ref(n))).name,'Предмет '+n);
    const count=calls.length;
    await loadRecord(ref(0));
    await loadRecord(ref(12));
    await loadRecord(ref(0));
    assert.equal(calls.length,count+1);
    await loadRecord(ref(1));
    assert.equal(calls.length,count+2);
    assert.equal(calls.at(-1),files.itemsmap[1][1]);
    assert.ok(!calls.includes('items')&&!calls.includes('itemsnames'));
});
