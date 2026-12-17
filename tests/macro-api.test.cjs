const {test, beforeEach} = require('node:test');
const assert = require('node:assert/strict');
const {cast} = require('../scripts/framework/macro-cast.js');
const {dice} = require('../scripts/framework/macro-dice.js');

let actor, token, writes;
beforeEach(() => {
    writes = [];
    actor = {
        uuid:'Scene.s.Token.a.Actor.x', isOwner:true,
        system:{attributes:{prof:3,spellcasting:'wis'}, abilities:{wis:{mod:2,dc:13},int:{mod:5,dc:16}},
            spells:{spell2:{value:1},pact:{value:1,level:4}}},
        getRollData:() => ({}), update:async data => writes.push(data)
    };
    token = {actor, document:{id:'a'}};
    global.canvas = {tokens:{controlled:[token],placeables:[]}};
    global.game = {
        user:{id:'player',character:{uuid:'Actor.other'}}, modules:new Map(), settings:{get:() => 100},
        dnd5e:{dataModels:{shared:{D20RollModificationField:{combineFields:() => ({bonus:'1d4'})}}}}
    };
    global.ChatMessage = class {
        static applyRollMode() {}
        static getSpeaker(data={}) { return {token:data.token?.id}; }
    };
    global.foundry = {applications:{api:{DialogV2:{wait:async () => true}}}};
});

test('caster remains a synthetic actor after selection changes, first source and bonuses respected',async () => {
    const ctx = await cast.resolve({baseLevel:2});
    canvas.tokens.controlled = [];
    assert.equal(ctx.actor,actor);
    assert.equal(ctx.token,token);
    assert.equal(ctx.dc,13);
    assert.equal(ctx.speaker.token,'a');
    assert.deepEqual(dice.attackData(ctx).parts,['2','3','1d4']);
    assert.equal((await cast.resolve()).actor,game.user.character);
    game.user.character = null;
    const manual = await cast.resolve();
    assert.equal(dice.attackData(manual),null);
    assert.deepEqual(dice.attackData(manual,{bonus:0}).parts,['0']);
});

test('multi-token caster choice, cancellation, manual fallback and foreign item isolation',async () => {
    canvas.tokens.controlled.push({actor:game.user.character});
    const dialog = foundry.applications.api.DialogV2;
    dialog.wait = async () => '1';
    const ctx = await cast.resolve({item:{actor,uuid:'item'}});
    assert.equal(ctx.actor,game.user.character);
    assert.equal(ctx.item,null);
    dialog.wait = async () => 'manual';
    assert.equal((await cast.resolve()).actor,null);
    dialog.wait = async () => null;
    assert.equal(await cast.resolve(),null);
});

test('slot level is independent of availability, Pact uses its own pool exactly once',async () => {
    const ctx = await cast.resolve({baseLevel:2});
    assert.deepEqual(cast.slots(ctx).map(x=>x.level),[2,3,4,5,6,7,8,9,4]);
    assert.equal(cast.canConsume(ctx,'spell1'),false);
    assert.equal(cast.canConsume(ctx,'spell9'),false);
    assert.equal(cast.canConsume(ctx,'pact'),true);
    assert.deepEqual(await Promise.all([cast.consume(ctx,'pact'),cast.consume(ctx,'spell2')]),['spent','spent']);
    assert.deepEqual(writes,[{'system.spells.pact.value':0}]);
    const other = await cast.resolve({baseLevel:2});
    actor.system.spells.spell2.value = 0;
    assert.equal(await cast.consume(other,'spell2'),'none');
    assert.equal(writes.length,1);
});

test('bound attack preserves its parts, native consumption and linked resources without a second slot write',async () => {
    const item = {actor,uuid:'Item.i',type:'spell',system:{level:2}};
    let usage;
    const activity = {item, actor, attack:{ability:'int'},criticalThreshold:19,
        getAttackData:() => ({parts:['@special'],data:{special:12}}),
        _prepareUsageConfig:config => ({...config, hasConsumption:true, consume:{resources:[0],spellSlot:true}}),
        consume:async config => { usage=config; return {}; }};
    const ctx = await cast.resolve({activity});
    assert.equal(ctx.dc,16);
    assert.deepEqual(dice.attackData(ctx).parts,['@special']);
    assert.equal(dice.attackData(ctx).options.criticalSuccess,19);
    assert.equal(await cast.consume(ctx,'pact'),'spent');
    assert.equal(usage.scaling,2);
    assert.equal(usage.spell.slot,'pact');
    assert.deepEqual(usage.consume.resources,[0]);
    assert.equal(writes.length,0);
    assert.equal(cast.canConsume(await cast.resolve({item}),'spell2'),false);
});

test('an uncertain response never causes a second write',async () => {
    actor.update = async () => { writes.push(1); return null; };
    const ctx = await cast.resolve({baseLevel:2});
    assert.equal(await cast.consume(ctx,'spell2'),'uncertain');
    assert.equal(await cast.consume(ctx,'spell2'),'uncertain');
    assert.equal(writes.length,1);
});

test('tooltip retains dropped and additional dice and never treats a dropped 20 as critical',() => {
    const roll = {formula:'2d20kh1 + 1d4 + 5', total:15, dice:[
        {faces:20,results:[{result:20,discarded:true},{result:7}]},{faces:4,results:[{result:3}]}]};
    assert.equal(dice.natural(roll),7);
    assert.equal(dice.tooltip(roll),'2d20kh1(<s>20</s> | 7) + 1d4(3) + 5 = <b>15</b>');
});

test('Foundry 14 rolls with a zero total are evaluated once, including when DSN probes a public message',async () => {
    const ctx = await cast.resolve();
    let evaluations=0, probes=0;
    const roll = {_evaluated:false,total:0,dice:[{faces:20,results:[]}],async evaluate(){
        evaluations++;
        this.dice[0].results.push({result:1});
        this._evaluated=true;
        return this;
    }};
    global.ChatMessage = class {
        constructor({rolls}) {
            rolls.forEach((r,i)=>{rolls[i]=JSON.stringify(r);});
            this.rolls=rolls.map(r=>JSON.parse(r));
        }
    };
    game.modules.set('dice-so-nice',{active:true});
    game.dice3d = {showForRoll:async r=>assert.equal(r,roll),pendingThrows:{
        shouldStampInteractive:()=>{probes++;return false;}
    }};
    assert.equal(await dice.resolve(roll,ctx),roll);
    assert.equal(await dice.resolve(roll,ctx),roll);
    assert.equal(evaluations,1);
    assert.equal(probes,2);
    assert.equal(dice.natural(roll),1);
});

test('private DSN waits on completion and sends evaluated rolls only to intended viewers',async () => {
    const context = await cast.resolve();
    const roll = {evaluated:true,dice:[{results:[{result:1}]}]};
    let release, args, finished=false;
    game.modules.set('dice-so-nice',{active:true});
    game.dice3d = {showForRoll:(...a) => {args=a; return new Promise(r => {release=r;});}};
    context.privacy.whisper = ['gm'];
    context.privacy.blind = true;
    const p = dice.resolve(roll,context).then(r => {finished=true; return r;});
    assert.equal(finished,false);
    assert.equal(args[0],roll);
    assert.deepEqual(args[3],['gm']);
    assert.equal(args[4],true);
    release(true);
    assert.equal(await p,roll);
    game.dice3d.isEnabled=() => false;
    assert.equal(await dice.resolve(roll,context),roll);
});

test('a capped volley fills waves across roll boundaries, retaining all dropped and critical dice',async () => {
    const ctx = await cast.resolve();
    const shown = [];
    game.modules.set('dice-so-nice',{active:true});
    game.dice3d = {showForRoll:async roll => shown.push(roll.dice.flatMap(d=>d.results.map(r=>r.result)))};
    game.settings.get = () => 5; // 6.4.6 displays at most four dice per wave.
    foundry.dice = {terms:{RollTerm:{fromData:data=>data}}};
    global.Roll = {fromTerms:terms=>({dice:terms.filter(t=>t.faces)})};
    const make = (faces,values) => ({evaluated:true,dice:[{faces,
        results:values.map(n=>({result:n,discarded:n===19})),toJSON:()=>({class:'Die',faces})}]});
    const rolls = [make(20,[19,20]),make(6,[1,2,3,4]),make(20,[12]),make(6,[5,6])];
    const resolved = await dice.resolveBatch(rolls,ctx);
    assert.deepEqual(shown,[[19,20,1,2],[3,4,12,5],[6]]);
    assert.equal(resolved.length,rolls.length);
    assert.ok(resolved.every((r,i)=>r===rolls[i]));
    assert.equal(dice.natural(rolls[0]),20);
});

test('interactive DSN uses final results and releases hooks',async () => {
    const ctx = await cast.resolve();
    const roll = {evaluated:true,dice:[{results:[{result:1}]}]};
    const final = {evaluated:true,dice:[{results:[{result:20}]}]};
    const handlers = new Map();
    global.Hooks = {on:(k,f)=>handlers.set(k,f), off:k=>handlers.delete(k)};
    foundry.utils = {randomID:()=>'r'};
    game.modules.set('dice-so-nice',{active:true});
    game.dice3d = {showForRoll:() => assert.fail('duplicate'),pendingThrows:{shouldStampInteractive:()=>true}};
    game.messages = new Map();
    ChatMessage.create = async data => ({...data,getFlag:()=>({state:'pending'})});
    const p = dice.resolve(roll,ctx);
    await new Promise(r=>setImmediate(r));
    game.messages.set('r',{rolls:[final]});
    handlers.get('diceSoNiceRollComplete')('r');
    assert.equal(await p,final);
    assert.equal(handlers.size,0);
});

test('Scorching Ray template works as a standalone Script macro with and without the API',async () => {
    const source=require('node:fs').readFileSync(require('node:path').join(__dirname,'../macros/scorching-ray-api.js'),'utf8');
    const script = new (async function(){}).constructor(source);
    let card, options;
    ChatMessage.create = async data=>{card=data;};
    await script();
    assert.match(card.content,/Scorching Ray/);
    assert.equal(writes.length,0);
    game.modules.set('fantik-automations',{api:{attacks:{sequence:async args=>{options=args;}}}});
    await script();
    assert.equal(options.count({level:2}),3);
    assert.equal(options.count({level:9}),10);
    assert.equal(options.damageType,'fire');
});

test('foreign items and exhausted charges never fall through to a normal slot',async () => {
    const ctx = await cast.resolve({item:{actor:game.user.character},baseLevel:2});
    assert.equal(cast.canConsume(ctx,'spell2'),false);
    const item = {actor, uuid:'Item.charges',system:{uses:{value:0}}};
    const activity = {item,actor, consumption:{targets:[{type:'itemUses'}]},
        _prepareUsageConfig:()=>({hasConsumption:true,consume:{resources:[0]}}),
        consume:async()=>assert.fail('empty item')};
    const bound = await cast.resolve({activity,baseLevel:2});
    assert.equal(cast.canConsume(bound,'spell2'),false);
    foundry.applications.api.DialogV2.wait = async () => false;
    assert.equal(await cast.consume(bound,'spell2'),'cancelled');
    assert.equal(writes.length,0);
});
