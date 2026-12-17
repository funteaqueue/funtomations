// Black-box authoring trials. Real browser, module ESM, queue, card handlers and Script example.
// Fake Foundry documents, deterministic dice, no connection to a world.
const {test,before,after} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const {chromium} = require('playwright');
const root = path.join(__dirname,'..');
const scorchingRay = fs.readFileSync(path.join(root,'macros/scorching-ray-api.js'),'utf8');
let browser;
before(async()=>{ browser=await chromium.launch({headless:true,channel:process.env.PLAYWRIGHT_CHANNEL||'chrome'}); });
after(async()=>{ await browser?.close(); });

async function setup(t,options={}) {
    const page = await browser.newPage({viewport:{width:1000,height:720}});
    const errors = [];
    page.setDefaultTimeout(4000);
    page.on('pageerror',error=>errors.push(error.message));
    t.after(async()=>{await page.close();assert.deepEqual(errors,[]);});
    await page.route('http://trial.test/**',route=>{
        const file = new URL(route.request().url()).pathname;
        if (file==='/') return route.fulfill({contentType:'text/html',body:
            '<link rel="stylesheet" href="/styles/macro-queue.css"><canvas width="700" height="400"></canvas><article></article>'});
        return route.fulfill({path:path.join(root,file)});
    });
    await page.goto('http://trial.test/');
    await page.evaluate(async ({options,scorchingRay})=>{
        const {cast} = await import('/scripts/framework/macro-cast.js');
        const {dice} = await import('/scripts/framework/macro-dice.js');
        const {targeting} = await import('/scripts/framework/macro-queue.js');
        const {attacks} = await import('/scripts/framework/macro-attacks.js');
        const {spellCards,renderSpellCard} = await import('/scripts/framework/spell-cards.js');
        window.probes = await import('/tests/fixtures/macro-spell-probes.mjs');
        window.log = {writes:[],rolls:[],cards:[],saves:[],hp:[],waves:[],vfx:[],jumps:[],notices:[]};
        const scene = {id:'s',grid:{units:'ft'}};
        const actor = {uuid:'Actor.caster',documentName:'Actor',isOwner:true,
            system:{details:{level:options.level??5},attributes:{spellcasting:'cha',prof:3},
                abilities:{cha:{mod:4,dc:15}},spells:Object.fromEntries(Array.from({length:9},(_,i)=>['spell'+(i+1),{value:2}]))},
            getRollData:()=>({}),update:async data=>{log.writes.push(data);return actor;}};
        const tokens = ['A','B','C'].map((id,i)=>{
            const x = 80+100*i;
            const target = {uuid:'Actor.'+id,isOwner:true,
                system:{attributes:{hp:{value:options.hp??15,max:15},ac:{value:15}}},
                applyDamage:async ([d])=>log.hp.push([id,d.type,d.value]),
                rollSavingThrow:async ({ability,target})=>log.saves.push([id,ability,target])};
            return {id,name:id,actor:target,visible:true,isVisible:true,center:{x,y:80},
                bounds:{contains:(px,py)=>Math.abs(px-x)<20 && Math.abs(py-80)<20},
                document:{id,actor:target,name:id,uuid:'Scene.s.Token.'+id,documentName:'Token',parent:scene}};
        });
        window.fromUuidSync = uuid=>uuid===actor.uuid ? actor : tokens.find(t=>t.document.uuid===uuid)?.document;
        window.canvas = {ready:true,scene,dimensions:{size:100,distance:5},app:{view:document.querySelector('canvas')},canvasCoordinatesFromClient:p=>p,
            tokens:{controlled:[{actor,document:{id:'caster',uuid:'Scene.s.Token.caster',parent:scene},center:{x:80,y:120}}],
                placeables:tokens,get:id=>tokens.find(t=>t.id===id)},
            grid:{measurePath:([p,q])=>({distance:Math.hypot(p.x-q.x,p.y-q.y)/5})}};
        const user = {id:'p',character:actor,active:true,isGM:!options.noGM,targets:new Set(['old']),viewedScene:'s'};
        const api = {cast,targeting,attacks,dice,spellCards,vfx:{play:spec=>log.vfx.push(spec.sprites.length)}};
        window.game = {user,users:new Map([['p',user]]),system:{version:'6.0.3'},
            modules:new Map([['fantik-automations',{active:true,api}]]),
            dnd5e:{dataModels:{shared:{D20RollModificationField:{combineFields:()=>({})}}}},
            settings:{get:(ns,key)=>key==='maxDiceNumber'?100:key==='rollMode'?'publicroll':false}};
        window.Hooks = {on:()=>1,off:()=>{}};
        window.ui = {notifications:{error:s=>log.notices.push(s),warn:s=>log.notices.push(s)}};
        let serial=0;
        window.foundry = {utils:{randomID:()=>String(++serial)},dice:{terms:{RollTerm:{fromData:t=>t}}}};
        if (options.dsn) {
            game.modules.set('dice-so-nice',{active:true});
            game.dice3d = {showForRoll:async r=>log.waves.push(r.dice.map(d=>d.faces))};
        }
        class Roll {
            static validate(f){return !!f;}
            static fromTerms(terms){return {dice:terms.filter(t=>t.faces)};}
            constructor(formula,data,opts){this.formula=formula;this.options=opts;}
            async evaluate(){
                if (this._evaluated) throw Error('Rerolled');
                this._evaluated=true;
                const [,n,f] = this.formula.match(/^(\d+)d(\d+)/);
                const faces=Number(f),attack=this instanceof D20Roll;
                const number=Number(n)*(this.options.isCritical?2:1);
                const values=attack ? [options.attacks?.shift()??12] : options.damages?.shift()??Array(number).fill(3);
                if (values.length!==number || values.some(n=>n<1||n>faces)) throw Error('Invalid deterministic dice');
                this.isCritical=attack?values[0]===20:this.options.isCritical;
                this.total=values.reduce((a,b)=>a+b,0)+(attack?7:faces===4?1:0);
                this.dice=[{faces,number,results:values.map(result=>({result})),toJSON(){return {class:'Die',faces,number};}}];
                log.rolls.push([faces,number,this.total,this.options.type??'attack']);
                return this;
            }
            toAnchor(){return document.createElement('a');}
        }
        class D20Roll extends Roll {}
        class DamageRoll extends Roll {}
        window.Roll=Roll;
        window.CONFIG={Dice:{D20Roll,DamageRoll},DND5E:{damageTypes:{fire:{},force:{},lightning:{},cold:{},necrotic:{}}}};
        window.ChatMessage = {
            getSpeaker:({token}={})=>({token:token?.id}),
            applyRollMode:data=>{data.blind=false;data.whisper=[];},
            async create(data){
                if(options.failPublication) throw Error('Publication failed');
                if(Array.isArray(data)) return Promise.all(data.map(d=>this.create(d)));
                const cfg=data.flags['fantik-automations'].spellCard;
                const msg={...data,id:'m'+log.cards.length,isContentVisible:true,getFlag:(ns,k)=>data.flags[ns]?.[k],
                    async update(patch){
                        for(const [key,value] of Object.entries(patch)){
                            const [,ns,flag,id]=key.split('.');
                            (data.flags[ns][flag]??={})[id]=value;
                        }
                        render();return msg;
                    }};
                const host=document.createElement('section');
                document.querySelector('article').append(host);
                function render(){
                    host.innerHTML='<div class="message-content"><damage-application></damage-application></div>';
                    renderSpellCard(msg,host);
                }
                render();
                log.cards.push({targets:(cfg.attacks?.map(a=>a.target)??cfg.targets).map(t=>t?.name),
                    totals:data.rolls.map(r=>r.total),save:cfg.save,onSave:data.system?.onSave,skip:data.flags['dice-so-nice']?.skip});
                return msg;
            }
        };
        const Script = (async function(){}).constructor;
        window.begin = (name,args)=>{
            const run = name==='ray' ? new Script(scorchingRay)() : probes[name]({...args,
                confirmJump:async (t,recommended)=>{log.jumps.push(t.id);return options.jump??recommended;}});
            window.finished = run.then(value=>({status:typeof value==='string'?value:'done'}),e=>({error:e.message}));
        };
    },{options,scorchingRay});
    const panel=page.locator('.fantik-queue');
    return {page,panel,
        async start(name,args={}) {
            await page.evaluate(([name,args])=>{begin(name,args);},[name,args]);
            await panel.waitFor();
        },
        async pick(ids) {
            for(const id of ids) await page.mouse.click(80+'ABC'.indexOf(id)*100,80);
        },
        async finish(expected={status:'done'}) {
            await panel.waitFor({state:'detached'});
            assert.deepEqual(await page.evaluate(()=>finished),expected);
            assert.deepEqual(await page.evaluate(()=>[...game.user.targets]),['old']);
            assert.equal(await page.locator('.fantik-queue-overlay,.fantik-queue-aim').count(),0);
            return page.evaluate(()=>log);
        }};
}

test('Scorching Ray | real Script, one slot and wave, repeated targets, critical and manual application',async t=>{
    const {page,start,pick,finish}=await setup(t,{dsn:true,attacks:[12,20,1]});
    await start('ray');
    await pick('ABA');
    const log=await finish();
    assert.deepEqual(log.writes,[{'system.spells.spell2.value':1}]);
    assert.deepEqual(log.waves,[[20,6,20,6,20,6]]);
    assert.deepEqual(log.vfx,[3]);
    assert.deepEqual(log.cards.map(c=>[c.targets,c.totals]),[[['A','A'],[19,6,8,6]],[['B'],[27,12]]]);
    assert.deepEqual(await page.locator('.fantik-hit-choice span').allTextContents(),['✓','×','✓']);
    assert.deepEqual(log.hp,[]);
    await page.locator('[data-kind=damage]').first().click();
    assert.deepEqual(await page.evaluate(()=>log.hp),[['A','fire',6]]);
});

test('Scorching Ray | upcast at 9, no payment on cancel',async t=>{
    const {page,panel,start,pick,finish}=await setup(t);
    await start('ray');
    await pick('A');
    await page.keyboard.press('Escape');
    assert.deepEqual((await finish()).writes,[]);
    await start('ray');
    await panel.locator('[data-slot]').selectOption({index:7});
    await pick('AAAAAAAAAA');
    const log=await finish();
    assert.equal(log.rolls.length,20);
    assert.deepEqual(log.writes,[{'system.spells.spell9.value':1}]);
});

test('Scorching Ray | simulate losing publication after payment; no automatic retry',async t=>{
    const {start,pick,finish}=await setup(t,{failPublication:true});
    await start('ray');await pick('AAA');
    const log=await finish({error:'Publication failed'});
    assert.equal(log.writes.length,1);
    assert.equal(log.cards.length,0);
    assert.equal(log.rolls.length,6);
    assert.equal(log.hp.length,0);
    assert.match(log.notices.join(' '),/ресурси/);
});

test('Eldritch Blast | scales with character level, not slot, even at tier boundaries',async t=>{
    const {page,panel,start,pick,finish}=await setup(t);
    for(const [level,count] of [[1,1],[4,1],[5,2],[10,2],[11,3],[16,3],[17,4],[20,4]]){
        await page.evaluate(n=>{game.user.character.system.details.level=n;log.rolls=[];log.cards=[];},level);
        await start('eldritchBlast');
        assert.equal(await panel.locator('[data-slot]').isHidden(),true);
        await pick('A'.repeat(count));
        const log=await finish();
        assert.equal(log.cards.length,1);
        assert.deepEqual(log.rolls.filter(r=>r[3]==='force'),Array(count).fill([10,1,3,'force']));
        assert.equal(log.rolls.length,2*count);
        assert.deepEqual(log.writes,[]);
    }
});

test('Magic Missile | target-only queue, zero d20s, one wave, unequal sums isolated per token',async t=>{
    const {panel,start,pick,finish}=await setup(t,{dsn:true,damages:[[1],[2],[4]]});
    await start('magicMissile');
    for(const key of ['slot','pay','modes']) assert.equal(await panel.locator('[data-'+key+']').isHidden(),true);
    await pick('ABA');
    const log=await finish();
    assert.deepEqual(log.waves,[[4,4,4]]);
    assert.deepEqual(log.rolls,[[4,1,2,'force'],[4,1,3,'force'],[4,1,5,'force']]);
    assert.deepEqual(log.cards.map(c=>[c.targets,c.totals,c.skip]),[[['A'],[2,5],true],[['B'],[3],true]]);
    assert.deepEqual(log.writes,[{'system.spells.spell1.value':1}]);
    assert.deepEqual(log.hp,[]);
});

test('Magic Missile | untargeted upcast clears partial assignments, optional payment',async t=>{
    const {panel,start,pick,finish}=await setup(t);
    await start('magicMissile',{level:3,spend:false});
    await pick('A'); await panel.locator('[data-none]').click();
    const log=await finish();
    assert.equal(log.rolls.length,5);
    assert.deepEqual(log.cards.map(c=>c.targets),[[]]);
    assert.deepEqual(log.writes,[]);
});

test('Chromatic Orb | repeat rejected, double and confirmation allow jump, single payment',async t=>{
    const {panel,start,pick,finish}=await setup(t,{attacks:[12,20],damages:[[2,2,5],[1,1,2,3,4,5]],dsn:true});
    await start('chromaticOrb',{element:'cold'});
    await pick('AA');
    assert.match(await panel.locator('[data-counter]').textContent(),/1 \/ 2/);
    await pick('B');
    const log=await finish();
    assert.deepEqual(log.jumps,['A']);
    assert.deepEqual(log.writes,[{'system.spells.spell1.value':1}]);
    assert.deepEqual(log.cards.map(c=>[c.targets,c.totals]),[[['A'],[9]],[['B'],[16]]]);
    assert.deepEqual(log.rolls.filter(r=>r[3]==='cold'),[[8,3,9,'cold'],[8,6,16,'cold']]);
    assert.deepEqual(log.waves,[[20,8],[20,8]]);
});

for(const [reason,options,jumps] of [
    ['no double and default decision',{damages:[[1,2,3]]},['A']],
    ['natural 1',{attacks:[1],damages:[[2,2,5]]},[]],
    ['declined',{jump:false,damages:[[2,2,5]]},['A']]
]) test('Chromatic Orb | no second attack when '+reason,async t=>{
    const {start,pick,finish}=await setup(t,options);
    await start('chromaticOrb');await pick('AB');
    const log=await finish();
    assert.deepEqual(log.jumps,jumps);
    assert.equal(log.cards.length,1);
    assert.equal(log.rolls.length,2);
    assert.equal(log.writes.length,1);
});

test('Chromatic Orb | both targets in caster range, but the jump exceeds 30 ft',async t=>{
    const {start,pick,finish}=await setup(t);
    await start('chromaticOrb');await pick('AC');
    const log=await finish({status:'out-of-range'});
    assert.deepEqual([log.rolls,log.writes,log.cards],[[],[],[]]);
});

for(const [hp,faces] of [[15,8],[14,12]]) test('Toll the Dead | d'+faces+', WIS save on the recorded token only',async t=>{
    const {page,start,pick,finish}=await setup(t,{hp,level:11,dsn:true});
    await start('tollTheDead');await pick('B');
    const log=await finish();
    assert.deepEqual(log.rolls,[[faces,3,9,'necrotic']]);
    assert.deepEqual(log.waves,[[faces]]);
    assert.deepEqual(log.cards[0].save,{ability:'wis',dc:15});
    assert.equal(log.cards[0].onSave,'none');
    assert.equal(log.writes.length,0);
    await page.locator('.fantik-recorded-save').click();
    assert.deepEqual(await page.evaluate(()=>log.saves),[['B','wis',15]]);
    assert.deepEqual(await page.evaluate(()=>log.hp),[]);
});

test('Toll the Dead | no GM returns an error, then explicit manual fallback',async t=>{
    const {page,start,pick,finish}=await setup(t,{noGM:true});
    await start('tollTheDead');await pick('A');
    const failure=await page.evaluate(()=>finished);
    assert.match(failure.error,/GM/);
    assert.deepEqual((await finish(failure)).rolls,[]);
    await start('tollTheDead',{manualWounded:true});await pick('A');
    const log=await finish();
    assert.deepEqual(log.rolls,[[12,2,6,'necrotic']]);
    assert.equal(await page.locator('.fantik-recorded-save').count(),0);
});

// Controls for the audit. These characterize 0.9.5, not requirements for future versions.
test('Comparison | independent attacks roll every queued d20 even if the first damage dice have no doubles', async t=>{
    const {page,pick,finish}=await setup(t,{damages:[[1,2,3],[4,5,6]]});
    await page.evaluate(()=>{
        const {attacks}=game.modules.get('fantik-automations').api;
        window.finished=attacks.sequence({name:'Independent rolls',baseLevel:1,count:2,
            damage:'3d8',damageType:'cold',buttons:[]}).then(()=>({status:'done'}));
    });
    await page.locator('.fantik-queue').waitFor();
    await pick('AB');
    const log=await finish();
    assert.deepEqual(log.rolls.map(r=>r[0]),[20,20,8,8]);
    assert.equal(log.cards.length,2);
});

test('Comparison | resolveBatch plus createCard can replay the same dice without rerolling',async t=>{
    const {page}=await setup(t,{dsn:true});
    const log=await page.evaluate(async()=>{
        const {cast,dice,spellCards}=game.modules.get('fantik-automations').api;
        const ctx=await cast.resolve({name:'Two display owners'});
        const damageRolls=await dice.resolveBatch([dice.damage('1d4 + 1',{type:'force'})],ctx);
        await spellCards.createCard({caster:ctx.actor,damageRolls});
        return window.log;
    });
    assert.equal(log.rolls.length,1);
    assert.deepEqual(log.waves,[[4],[4]]);
    assert.equal(log.cards.length,1);
});

test('Chromatic Orb | manual jump without doubles to a target beyond initial caster range',async t=>{
    const {page,start,pick,finish}=await setup(t,{jump:true,damages:[[1,2,3],[4,5,6]]});
    await page.evaluate(()=>{canvas.tokens.controlled[0].center={x:-320,y:80};});
    await start('chromaticOrb');await pick('AB');
    const log=await finish();
    assert.deepEqual(log.jumps,['A']);
    assert.deepEqual(log.cards.map(c=>c.totals),[[6],[15]]);
    assert.equal(log.writes.length,1);
});

const orbTests = require('./fixtures/orb-v35-trials.cjs');
const reference = process.env.FANTIK_ORB_SOURCE && fs.readFileSync(process.env.FANTIK_ORB_SOURCE,'utf8');
orbTests({test,setup,source:fs.readFileSync(path.join(root,'macros/chromatic-orb-api.js'),'utf8'),edition:'API',reference});
if (reference) orbTests({test,setup,source:reference});
