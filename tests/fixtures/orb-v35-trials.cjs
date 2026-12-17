// Run the supplied Script as-is. Only the surrounding Foundry documents are simulated.
const assert = require('node:assert/strict');
const {createHash} = require('node:crypto');
const {join} = require('node:path');

module.exports = function orbTests({test:register,setup,source,edition='v3.5',reference}) {
    const test=(name,fn)=>register('Orb '+edition+' | '+name,fn);
    async function open(t,options={},script=source) {
        const {page,pick}=await setup(t,{dsn:true,...options});
        await page.evaluate(async ({source,options})=>{
            const {renderSpellCard}=await import('/scripts/framework/spell-cards.js');
            const [a,b,c]=canvas.tokens.placeables;
            for (const token of [a,b,c]) Object.assign(token,{x:token.center.x-10,y:70,w:20,h:20});
            canvas.grid.size=20;
            canvas.clientCoordinatesFromCanvas=p=>p;
            // First cast 80 ft to A, then 20 ft from A to B. C is 40 ft away from A.
            canvas.tokens.controlled[0].center={x:-320,y:80};
            game.user.targets=new Set([c]);
            canvas.tokens.setTargets=ids=>{game.user.targets=new Set(ids.map(id=>canvas.tokens.get(id)));};
            game.user.setFlag=async(_ns,_key,type)=>{log.element=type;};
            const actor=game.user.character;
            actor.system.spells.pact={value:1,level:4};
            if(options.rejectDebit) actor.update=async data=>{log.writes.push(data);return false;};
            if(options.assigned) canvas.tokens.controlled=[];
            if(options.midi) game.modules.set('midi-qol',{active:true});
            if(options.noAPI) game.modules.delete('fantik-automations');
            if(options.teardown) {
                const handlers=new Map();
                Hooks.on=(name,fn)=>{handlers.set(name,fn);return name;};
                Hooks.off=name=>handlers.delete(name);
                window.tearDown=()=>handlers.get('canvasTearDown')();
            }
            if(options.empty) actor.system.spells.spell1.value=0;
            if(options.manual) {game.user.character=null;canvas.tokens.controlled=[];}
            if(options.bound) {
                const item={uuid:'Item.orb',actor,name:'Chromatic Orb',system:{level:1}};
                const activity={type:'attack',item,actor,criticalThreshold:19,
                    getAttackData:()=>({parts:['7'],data:{}}),
                    _prepareUsageConfig:config=>({...config,hasConsumption:true}),
                    consume:async config=>{log.cost=config;return {};}};
                actor.items=[item];
                item.system.activities=new Map([['orb',activity]]);
            }
            if(options.disadvantage) game.dnd5e.dataModels.shared.D20RollModificationField.combineFields=()=>({disadvantage:true});
            const d20=CONFIG.Dice.D20Roll;
            CONFIG.Dice.D20Roll=class extends d20 {
                async evaluate() {
                    log.attackOptions={...this.options,formula:this.formula};
                    await super.evaluate();
                    this.isCritical=this.dice[0].results[0].result>=this.options.criticalSuccess;
                    return this;
                }
            };
            Roll.prototype.toAnchor=function({classes,dataset,attrs}) {
                const a=document.createElement('a');
                a.classList.add(...classes);
                Object.assign(a.dataset,dataset);
                a.setAttribute('style',attrs.style);
                return a;
            };
            Object.assign(log,{creates:0,updates:0,retries:0,snapshots:[],pending:[],removed:[]});
            foundry.applications={api:{DialogV2:{confirm:async()=>true,wait:async dialog=>{
                if (dialog.buttons.some(b=>b.action==='continue')) {log.prompted=true;return true;}
                if (!dialog.buttons.some(b=>b.action==='retry')) throw Error('Unexpected dialog');
                return ++log.retries===1;
            }}}};
            window.ChatMessage=Object.assign(class {constructor(data){Object.assign(this,data);}},ChatMessage);
            ChatMessage.applyMode=ChatMessage.applyRollMode=data=>Object.assign(data,
                options.blind?{whisper:['gm'],blind:true}:{whisper:[],blind:false});
            if (options.interactive) {
                game.messages=new Map();
                game.dice3d.pendingThrows={shouldStampInteractive:()=>true,isPending:()=>false};
            }
            ChatMessage.create=async data=>{
                if (options.noAPI) {log.fallback=data.content;return data;}
                if(options.interactive && !data.flags) {
                    const [roll]=data.rolls;
                    log.pending.push(roll.dice[0].faces);
                    if (roll.dice[0].faces===20) {
                        const final=Object.create(roll);
                        Object.assign(final,{isCritical:true,total:27,dice:[{faces:20,results:[{result:20}]}]});
                        game.messages.set(data._id,{rolls:[final]});
                    }
                    return {...data,id:data._id,getFlag:()=>null,delete:()=>log.removed.push(data._id)};
                }
                log.creates++;
                if (options.failOnce && log.creates===1) {
                    data.rolls[0]=JSON.stringify(data.rolls[0]);
                    throw Error('Simulated first publish rejected');
                }
                const msg={...data,id:data._id,isContentVisible:true,
                    getFlag(ns,key){return this.flags[ns]?.[key];},
                    async update(patch){
                        log.updates++;
                        for(const [key,value] of Object.entries(patch)) {
                            const path=key.split('.');
                            const prop=path.pop();
                            const obj=path.reduce((parent,k)=>parent[k]??={},this);
                            if (prop.startsWith('-=')) delete obj[prop.slice(2)];
                            else obj[prop]=value;
                        }
                        render();return this;
                    }};
                function render(){
                    const host=document.querySelector('article');
                    host.innerHTML='<div class="message-content"><damage-application></damage-application></div>';
                    const tray=host.querySelector('damage-application');
                    renderSpellCard(msg,host);
                    log.snapshots.push({
                        resources:msg.flags.world.fantikChromaticOrb.resources,
                        blind:msg.blind,skip:msg.flags['dice-so-nice']?.skip,
                        targeted:!!msg.flags['fantik-automations']?.spellCard,
                        id:msg.id,history:msg.flags.world.fantikChromaticOrb.history.map(r=>[r.n,r.d,r.dbl]),
                        targets:msg.system?.targets.map(t=>t.name)??[],rolls:msg.rolls.map(r=>r.total),
                        tray:tray.isConnected && tray.open===true
                    });
                }
                render();return msg;
            };
            const Script=(async function(){}).constructor;
            window.orbFinished=new Script(source)();
        },{source:script,options});
        const panel=page.locator('#fantik-orb-chain');
        if (!options.noAPI) await panel.waitFor();
        return {page,pick,panel,
            leap:panel.locator('[data-actions] button').filter({hasText:'Стрибок'}),
            async done(){
                await panel.waitFor({state:'detached'});
                const state=await page.evaluate(async()=>{
                    await orbFinished;
                    return {log,targets:[...game.user.targets].map(t=>t.id),lock:!!window[Symbol.for('fantik.chromaticOrb.chain')]};
                });
                assert.equal(state.lock,false);
                assert.deepEqual(state.targets,['C']);
                assert.deepEqual(state.log.notices,[]);
                return state.log;
            }};
    }

    test('no double still allows manual jump, one evolving card, only latest damage',async t=>{
        const {page,pick,panel,leap,done}=await open(t,{attacks:[12,20],damages:[[1,2,3],[1,1,2,3,4,5]]});
        await pick('AB');
        await leap.waitFor();
        assert.equal(await panel.locator('.orb-primary').textContent(),'Завершити');
        assert.equal(await page.evaluate(()=>log.rolls.length),2);
        await leap.click();
        const log=await done();
        assert.deepEqual([log.creates,log.updates,log.writes.length],[1,1,1]);
        const [first,last]=log.snapshots;
        assert.equal(first.id,last.id);
        assert.deepEqual(first.history,[['A',6,[]]]);
        assert.deepEqual(last.history,[['A',6,[]],['B',16,[1]]]);
        assert.deepEqual([first.targets,first.rolls,last.targets,last.rolls],[['A'],[6],['B'],[16]]);
        assert.ok(first.tray && last.tray);
        assert.deepEqual(log.hp,[]);
    });

    test('double recommends a jump, moved target rechecked, GM may stop',async t=>{
        const {page,pick,panel,leap,done}=await open(t,{damages:[[3,3,1]]});
        await pick('AAC');
        assert.match(await panel.locator('[data-counter]').textContent(),/1 \/ 2/);
        await pick('B');
        await leap.waitFor();
        assert.equal(await panel.locator('.orb-primary').textContent(),'Стрибок');
        await page.evaluate(()=>{canvas.tokens.get('B').center.x+=100;});
        await leap.click();
        assert.match(await panel.locator('[data-status]').textContent(),/відстань/);
        await panel.locator('[data-actions] button').filter({hasText:'Завершити'}).click();
        const log=await done();
        assert.deepEqual([log.rolls.length,log.writes.length,log.updates],[2,1,0]);
    });

    test('visible natural 1 ends chain, retry reuses original rolls and payment',async t=>{
        const {pick,done}=await open(t,{attacks:[1],damages:[[4,4,2]],failOnce:true});
        await pick('AB');
        const log=await done();
        assert.deepEqual([log.creates,log.retries,log.writes.length,log.rolls.length],[2,1,1,2]);
        assert.deepEqual(log.snapshots.map(s=>s.rolls),[[10]]);
        assert.deepEqual(log.waves,[[20],[8]]);
    });

    test('interactive d20 changes to 20 before damage, temporary messages cleaned up',async t=>{
        const {pick,panel,done}=await open(t,{interactive:true,attacks:[9]});
        await pick('A');
        await panel.locator('.orb-primary').click();
        const log=await done();
        assert.deepEqual(log.pending,[20,8]);
        assert.equal(log.removed.length,2);
        assert.deepEqual(log.waves,[]);
        assert.deepEqual(log.snapshots[0].rolls,[18]);
        assert.ok(log.snapshots[0].skip);
    });

    test('Pact, element, partial queue cleared, automatic disadvantage plus manual advantage',async t=>{
        const {pick,panel,done}=await open(t,{disadvantage:true});
        await panel.locator('[name=level]').selectOption('pact');
        await panel.locator('[name=type]').selectOption('cold');
        await panel.locator('[data-mode=adv]').click();
        await pick('AB');
        await panel.locator('[data-untargeted]').click();
        const log=await done();
        assert.deepEqual(log.writes,[{'system.spells.pact.value':0}]);
        assert.equal(log.element,'cold');
        assert.deepEqual(log.rolls[1],[8,6,18,'cold']);
        assert.ok(log.attackOptions.advantage && log.attackOptions.disadvantage);
        assert.equal(log.snapshots[0].targeted,false);
        assert.deepEqual(log.snapshots[0].targets,[]);
    });

    test('bound activity consumption and critical on 19, no standalone debit',async t=>{
        const {pick,panel,done}=await open(t,{bound:true,attacks:[19]});
        await panel.locator('[name=level]').selectOption('9');
        await pick('A');
        await panel.locator('.orb-primary').click();
        const log=await done();
        assert.equal(log.cost.spell.slot,'spell9');
        assert.equal(log.cost.scaling,8);
        assert.equal(log.writes.length,0);
        assert.equal(log.rolls[1][1],22);
    });

    test('blind natural 1 does not reveal the result or force a stop',async t=>{
        const {pick,panel,leap,done}=await open(t,{blind:true,attacks:[1]});
        await pick('AB');
        await leap.waitFor();
        assert.equal(await panel.locator('[data-status]').textContent(),'Результат бачить майстер');
        await panel.locator('[data-actions] button').filter({hasText:'Завершити'}).click();
        assert.equal((await done()).snapshots[0].blind,true);
    });

    test('manual bonus, no caster, no 3D dice',async t=>{
        const {panel,done}=await open(t,{manual:true,dsn:false});
        await panel.locator('[name=bonus]').fill('4');
        await panel.locator('[name=bonus]').blur();
        await panel.locator('[data-untargeted]').click();
        const log=await done();
        assert.equal(log.attackOptions.formula,'1d20 + 4');
        assert.deepEqual(log.writes,[]);
        assert.deepEqual(log.waves,[]);
    });

    test('empty slot, card only',async t=>{
        const {panel,done}=await open(t,{empty:true});
        await panel.locator('[data-card]').click();
        const log=await done();
        assert.deepEqual([log.writes,log.rolls,log.snapshots[0].history],[[],[],[]]);
        assert.equal(log.snapshots[0].resources,'none');
    });

    test('cancel after undo spends nothing',async t=>{
        const {page,pick,done}=await open(t);
        await pick('A');
        await page.keyboard.press('Backspace');
        await page.keyboard.press('Escape');
        const log=await done();
        assert.deepEqual([log.writes,log.rolls,log.creates],[[],[],0]);
    });

    test('unconfirmed charge, continue without another debit on jump',async t=>{
        const {pick,leap,done}=await open(t,{rejectDebit:true,midi:true});
        await pick('AB');
        await leap.click();
        const log=await done();
        assert.ok(log.prompted);
        assert.equal(log.writes.length,1);
        assert.deepEqual(log.snapshots.map(s=>s.resources),['uncertain','uncertain']);
    });

    test('assigned character, explicitly free cast, no target for the last step',async t=>{
        const {pick,panel,leap,done}=await open(t,{assigned:true});
        await panel.locator('[data-toggle=consume]').click();
        await pick('AB');
        await leap.waitFor();
        await panel.locator('[data-untargeted]').click();
        const log=await done();
        assert.equal(log.writes.length,0);
        assert.deepEqual(log.snapshots.map(s=>s.targeted),[true,false]);
        assert.deepEqual(log.snapshots[1].targets,[]);
        assert.deepEqual(log.snapshots[1].history.map(r=>r[0]),['A',null]);
    });

    test('scene teardown during planning releases the lock',async t=>{
        const {page,pick,done}=await open(t,{teardown:true});
        await pick('A');
        await page.evaluate(()=>tearDown());
        const log=await done();
        assert.deepEqual([log.writes,log.rolls,log.creates],[[],[],0]);
    });

    if (edition==='API') test('missing module offers the original themed card only',async t=>{
        const {done}=await open(t,{noAPI:true});
        const log=await done();
        assert.match(log.fallback,/Хроматична сфера/);
        assert.deepEqual([log.writes,log.rolls],[[],[]]);
    });

    if (reference) test('same panel, settings, jump decision and 260px card as v3.5',async t=>{
        async function capture(script) {
            const {page,pick,panel,leap,done}=await open(t,{attacks:[12,20]},script);
            const samples=[];
            const sample=async (locator,name)=>{
                const markup=await locator.evaluate(e=>e.outerHTML);
                samples.push(createHash('sha256').update(markup).digest('hex'));
                const path=process.env.FANTIK_ORB_PREVIEW && script===source
                    ? join(process.env.FANTIK_ORB_PREVIEW,name+'.png') : undefined;
                const png=await locator.screenshot({path});
                samples.push(createHash('sha256').update(png).digest('hex'));
            };
            await sample(panel,'orb-main');
            await panel.locator('[data-gear]').click();
            await sample(panel.locator('[data-settings]'),'orb-settings');
            await panel.locator('[data-gear]').click();
            await pick('AB');
            await leap.waitFor();
            await sample(panel,'orb-jump');
            await leap.click();
            await done();
            const card=page.locator('article .fantik-spell-card');
            await page.locator('article').evaluate(e=>e.style.width='260px');
            await card.evaluate(async e=>Promise.all([...e.querySelectorAll('img')].map(img=>img.decode())));
            assert.ok(await card.evaluate(e=>e.scrollWidth<=e.clientWidth));
            await sample(card,'orb-card');
            return samples;
        }
        assert.deepEqual(await capture(source),await capture(reference));
    });
};
