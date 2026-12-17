// Real browser events + local ESM modules, fake Foundry documents and deterministic dice.
const {test} = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const fs = require('node:fs');
const {chromium} = require('playwright');

test('macro API works without automation modules, with ordered attacks, privacy and cleanup',async () => {
    const browser = await chromium.launch({headless:true, channel:process.env.PLAYWRIGHT_CHANNEL || 'chrome'});
    try {
        const page = await browser.newPage({viewport:{width:900,height:600}});
        const errors = [];
        page.on('pageerror',e => errors.push(e.message));
        await page.route('http://fantik.test/**', route => {
            const file = new URL(route.request().url()).pathname;
            if (file === '/') return route.fulfill({contentType:'text/html',body:
                '<link rel="stylesheet" href="/styles/macro-queue.css"><style>body{background:#272526;margin:0}canvas{position:fixed;inset:0}article{width:250px;position:absolute;right:0;display:grid;gap:10px}</style><canvas width="900" height="600"></canvas><article></article>'});
            return route.fulfill({path:path.join(__dirname,'..',file)});
        });
        await page.goto('http://fantik.test/');
        if (process.env.FOUNDRY_PUBLIC) {
            const fonts = path.join(process.env.FOUNDRY_PUBLIC,'fonts/fontawesome');
            await page.route('http://fantik.test/webfonts/fa-solid-900.woff2',
                route=>route.fulfill({path:path.join(fonts,'webfonts/fa-solid-900.woff2')}));
            await page.addStyleTag({path:path.join(fonts,'css/all.min.css')});
        }
        await page.evaluate(async (example) => {
            window.api = (await import('/scripts/framework/macro-attacks.js')).attacks;
            const {renderSpellCard} = await import('/scripts/framework/spell-cards.js');
            const hooks = new Map();
            window.Hooks = {on:(k,f)=>{hooks.set(k,f);return 1;},off:k=>hooks.delete(k), call:(k,...args)=>hooks.get(k)?.(...args)};
            window.result = {cards:[],writes:[],throws:[],modes:[],applied:[],vfx:[]};
            const actor = {uuid:'Actor.caster', isOwner:true, system:{attributes:{spellcasting:'cha',prof:3},
                abilities:{cha:{mod:4}},spells:{spell2:{value:2}}},getRollData:()=>({}),
                update:async data=>result.writes.push(data)};
            const tokens = ['A','B'].map((id,i)=>({id, visible:true,isVisible:true, center:{x:100+i*150,y:100},
                bounds:{contains:(x,y)=>Math.abs(x-100-i*150)<25 && Math.abs(y-100)<25},
                name:i ? 'Вартовий північної брами' : 'Вовк',
                actor:{uuid:'Actor.'+id,isOwner:true,system:{attributes:{ac:{value:18}}},
                    applyDamage:async ([d],o)=>result.applied.push([id,d.value,o.fantikEntryId])},
                document:{documentName:'Token',uuid:'Scene.s.Token.'+id}}));
            window.fromUuidSync = uuid => ({documentName:'Token',actor:tokens.find(t=>t.document.uuid===uuid)?.actor});
            window.canvas = {ready:true, scene:{id:'s', grid:{units:'ft'}},app:{view:document.querySelector('canvas')},
                tokens:{controlled:[{actor,document:{id:'c',uuid:'Scene.s.Token.c',parent:{id:'s'}},center:{x:175,y:180}}], placeables:tokens,get:id=>tokens.find(t=>t.id===id)},
                clientCoordinatesFromCanvas:p=>p,canvasCoordinatesFromClient:p=>p, dimensions:{distance:5,size:50},
                grid:{measurePath:()=>({distance:10})}};
            window.game = {user:{id:'p',targets:new Set(['old'])},modules:new Map(),settings:{get:()=>false},
                dnd5e:{dataModels:{shared:{D20RollModificationField:{combineFields:()=>({})}}}}};
            window.Roll = class {
                static validate(s) {return !!s;}
                static fromTerms(terms) {return {evaluated:true,dice:terms.filter(t=>t.faces)};}
                constructor(formula,data,options) {Object.assign(this,{formula,options});}
                async evaluate() {
                    if (this._evaluated) throw new Error('Roll already evaluated');
                    const attack = this.formula.includes('d20');
                    if (attack) result.modes.push(this.options.advantage ? 'adv' : this.options.disadvantage ? 'dis':'normal');
                    this.total = attack ? [18,26,10][result.modes.length-1] ?? 18 : this.options.isCritical ? 14 : 7;
                    this.isCritical = attack ? result.modes.length===2 : this.options.isCritical;
                    const faces = attack ? 20 : 6, number = attack ? 1 : this.isCritical ? 4 : 2;
                    const results = Array.from({length:number},()=>({result:attack && this.isCritical ? 20 : 5}));
                    this.dice = [{faces,number,results,toJSON(){return {class:'Die',faces,number,results,options:this.options};}}];
                    this._evaluated = true;
                    return this;
                }
                toAnchor({dataset,attrs}) {
                    const link = document.createElement('a');
                    Object.assign(link.dataset,dataset);
                    link.style.cssText = attrs.style;
                    return link;
                }
            };
            window.CONFIG = {Dice:{D20Roll:Roll,DamageRoll:Roll},DND5E:{damageTypes:{fire:{label:'Вогонь'}}}};
            window.ChatMessage = {
                applyRollMode(data){data.whisper=window.privateRoll?['p']:[];},getSpeaker({token}){return {token:token?.id};},
                async create(data) {
                    const batch = Array.isArray(data) ? data : [data];
                    const article = document.querySelector('article');
                    article.replaceChildren();
                    game.user.isGM = true;
                    const renders = batch.map(card=>{
                        result.cards.push(card);
                        const host = document.createElement('div');
                        article.append(host);
                        const msg={...card,id:'m'+result.cards.length,isContentVisible:true,getFlag:(ns,key)=>card.flags[ns]?.[key],
                            async update(patch){
                                for(const [key,value] of Object.entries(patch)){
                                    const [_,ns,flag,id]=key.split('.');
                                    (card.flags[ns][flag]??={})[id]=value;
                                }
                                render();
                                return msg;
                            }};
                        function render(){host.innerHTML='<div class="message-content"></div>';renderSpellCard(msg,host);}
                        return render;
                    });
                    window.redraw=()=>renders.forEach(render=>render());
                    redraw();
                    return data;
                }
            };
            window.start = (opts={}) => {
                window.run = api.sequence({name:'Scorching Ray',baseLevel:2,count:({level})=>level+1,
                    damage:'2d6',damageType:'fire',range:15,...opts});
            };
            game.modules.set('fantik-automations',{api:{attacks:api,vfx:{play:spec=>result.vfx.push(spec)}}});
            const original = api.sequence;
            game.modules.get('fantik-automations').api.attacks={sequence:opts=>{
                window.exampleOptions=opts;
                return window.run=original(opts);
            }};
            const Script = (async function(){}).constructor;
            new Script(example)();
        },fs.readFileSync(path.join(__dirname,'../macros/scorching-ray-api.js'),'utf8'));
        const panel = page.locator('.fantik-queue');
        const button = key => panel.locator('[data-'+key+']');
        await panel.waitFor({timeout:3000});
        await page.mouse.click(100,100);
        await page.mouse.click(250,100);
        await page.keyboard.press('Backspace');
        assert.equal(await button('counter').textContent(),'Цілі 1 / 3');
        await panel.locator('[data-mode=adv]').click();
        await page.mouse.click(250,100);
        await panel.locator('[data-mode=dis]').click();
        if (process.env.FANTIK_PREVIEW) await page.screenshot({path:'output/playwright/queue.png'});
        await page.mouse.click(100,100);
        const result = await page.evaluate(async () => {
            const {rows,resources,rolls} = await run;
            return {resources, targets:rows.map(a=>a.target.token), totals:rows.map(a=>rolls[a.damageRoll].total),
                writes:window.result.writes, modes:window.result.modes, previous:[...game.user.targets]};
        });
        assert.deepEqual(result,{resources:'spent', targets:['Scene.s.Token.A','Scene.s.Token.B','Scene.s.Token.A'],
            totals:[7,14,7], writes:[{'system.spells.spell2.value':1}],modes:['normal','adv','dis'],previous:['old']});
        assert.deepEqual(await page.evaluate(()=>[result.vfx.length,result.vfx[0].sprites.length,
            result.vfx[0].sprites.map(e=>e.keyframes[0].t),result.vfx[0].visibilityTokens]),
            [1,3,[0,85,170],['Scene.s.Token.c','Scene.s.Token.A','Scene.s.Token.B','Scene.s.Token.A']]);
        assert.deepEqual(await page.evaluate(async()=>{
            const {message,messages,rolls}=await run;
            return [message===messages[0],messages.map(m=>[
                m.rolls.map(r=>rolls.indexOf(r)),
                m.flags['fantik-automations'].spellCard.attacks.map(e=>[e.id,e.target.token,e.attackRoll,e.damageRoll])
            ])];
        }),[true,[
            [[0,1,4,5],[['r0','Scene.s.Token.A',0,1],['r2','Scene.s.Token.A',2,3]]],
            [[2,3],[['r1','Scene.s.Token.B',0,1]]]
        ]]);
        assert.equal(await page.locator('article img').count(),2);
        const hints = page.locator('article .fantik-attack-hint');
        assert.deepEqual(await hints.allTextContents(),['Влучає','Промах','Крит']);
        assert.deepEqual(await page.locator('article .fantik-row > span').allTextContents(),['#1','#3','#2']);
        assert.ok(await page.evaluate(()=>result.cards.every(c=>!JSON.stringify(c).includes('fantik-attack-hint'))));
        const hits = page.locator('article .fantik-hit-choice');
        const choose = id => page.locator('[data-fantik-entry="'+id+'"] .fantik-hit-choice').click();
        const apply = page.locator('article [data-kind=damage]');
        const sums = page.locator('article .fantik-selected-total');
        const totals = page.locator('article [data-kind=damage] b');
        assert.equal(await hits.count(),3);
        assert.equal(await page.locator('article [data-kind=healing]').count(),0);
        assert.equal(await apply.first().isDisabled(),false);
        assert.deepEqual(await hits.locator('span').allTextContents(),['✓','×','✓']);
        assert.deepEqual(await sums.allTextContents(),['1 / 2','1 / 1']);
        assert.deepEqual(await totals.allTextContents(),['7','14']);
        assert.deepEqual(await page.evaluate(()=>result.applied),[]);
        assert.equal(await page.locator('.fantik-illustrated > div > [data-fantik-chain-controls]').count(),2);
        await page.evaluate(()=>document.fonts.ready);
        assert.ok(await page.locator('.fantik-row').evaluateAll(rows=>rows.every(row=>row.offsetHeight<=34)));
        if (process.env.FANTIK_PREVIEW) await page.locator('article').screenshot({path:'output/playwright/card.png'});
        await choose('r1');
        await choose('r2');
        await page.evaluate(()=>redraw());
        assert.deepEqual(await hints.allTextContents(),['Влучає','Влучає','Промах']);
        assert.deepEqual(await sums.allTextContents(),['2 / 2','0 / 1']);
        assert.deepEqual(await totals.allTextContents(),['14','0']);
        assert.equal(await apply.last().isDisabled(),true);
        assert.deepEqual(await page.evaluate(()=>result.applied),[]);
        await page.evaluate(()=>{game.user.isGM=false;redraw();});
        assert.equal(await hits.count(),0);
        assert.equal(await hints.count(),0);
        assert.equal(await apply.count(),0);
        if (process.env.FANTIK_PREVIEW) await page.locator('article').screenshot({path:'output/playwright/player.png'});
        await page.evaluate(()=>{game.user.isGM=true;redraw();});
        assert.equal(await page.locator('article .fantik-target-name').count(),2);
        assert.equal(await page.locator('article').evaluate(el=>el.scrollWidth<=el.clientWidth),true);
        await apply.first().click();
        assert.deepEqual(await page.evaluate(()=>result.applied),[['A',7,'r0'],['A',7,'r2']]);
        assert.equal(await apply.first().isHidden(),true);
        assert.deepEqual(await sums.allTextContents(),['Застосовано 2 / 2','0 / 1']);
        assert.equal(await page.locator('article .fantik-hit-choice:disabled').count(),2);
        await choose('r1');
        await apply.last().click();
        assert.deepEqual(await page.evaluate(()=>result.applied),[['A',7,'r0'],['A',7,'r2'],['B',14,'r1']]);
        assert.deepEqual(await page.evaluate(()=>result.cards.map(c=>c.rolls.length)),[4,2]);

        await page.evaluate(()=>{window.privateRoll=true;start({allowRepeatedTargets:false,animate:()=>result.vfx.push('unexpected')});});
        await page.mouse.click(100,100);
        await page.mouse.click(100,100);
        assert.equal(await button('counter').textContent(),'Цілі 1 / 3');
        await button('pay').click();
        await button('slot').selectOption({index:7});
        assert.equal(await button('counter').textContent(),'Цілі 1 / 10');
        await button('slot').selectOption({index:0});
        assert.equal(await button('pay').getAttribute('aria-checked'),'false');
        await button('none').click();
        assert.deepEqual(await page.evaluate(async () => {
            const {rows,resources,message} = await run;
            return [rows.length,rows.every(r=>r.target===null),resources,result.writes.length,message.whisper];
        }),[3,true,'none',1,['p']]);
        assert.equal(await page.locator('article .fantik-hit-choice,article select').count(),0);
        assert.equal(await page.evaluate(()=>result.vfx.length),1);

        // Identical names and shared actors must still get separate cards by token UUID.
        await page.evaluate(()=>{
            const [a,b] = canvas.tokens.placeables;
            b.name=a.name;
            b.actor=a.actor;
            window.renders=[];
            start({count:3,renderCard:({body,rows,rolls})=>{
                renders.push([rows.map(r=>r.number),rolls.length]);
                return body;
            }});
        });
        await button('pay').click();
        await page.mouse.click(100,100);
        await page.mouse.click(250,100);
        await page.mouse.click(250,100);
        assert.deepEqual(await page.evaluate(async()=>{
            const {messages}=await run;
            result.cards.splice(-2);
            return [renders,messages.map(m=>m.whisper),result.writes.length];
        }),[[[[1],2],[[2,3],4]],[['p'],['p']],1]);
        assert.deepEqual(await sums.allTextContents(),['1 / 1','2 / 2']);

        await page.evaluate(()=>start());
        await page.mouse.click(100,100);
        await page.keyboard.press('Escape');
        assert.equal(await page.evaluate(()=>run),null);
        await page.evaluate(()=>start());
        await page.evaluate(()=>Hooks.call('canvasTearDown'));
        assert.equal(await page.evaluate(()=>run),null);
        assert.equal(await page.locator('.fantik-queue,.fantik-queue-overlay,.fantik-queue-aim').count(),0);

        await page.evaluate(()=>start({count:5,animate:()=>result.vfx.push('unexpected'),
            renderCard:()=>'<div>missing rows</div>'}));
        await page.mouse.click(100,100);
        await button('pay').click();
        await button('start').click();
        assert.deepEqual(await page.evaluate(async () => {
            const {rows, complete, resources} = await run;
            result.cards.pop();
            return [rows.length,complete,resources];
        }),[1,true,'none']);
        assert.equal(await page.locator('article select option').count(),1);
        assert.equal(await page.evaluate(()=>result.vfx.length),1);

        await page.evaluate(()=>{
            window.privateRoll=false;
            start({count:2,animate:()=>result.vfx.push('unexpected')});
        });
        await button('gear').click();
        await button('animate').click();
        await button('pay').click();
        await page.mouse.click(100,100);
        await page.mouse.click(250,100);
        await page.evaluate(async()=>{await run;result.cards.splice(-2);});
        assert.equal(await page.evaluate(()=>result.vfx.length),1);

        await page.evaluate(()=>{
            start({count:2,animate:async()=>{throw new Error('test animation');},
                renderCard:()=>{throw new Error('test renderer');}});
        });
        await button('pay').click();
        await page.mouse.click(100,100);
        await page.mouse.click(250,100);
        assert.equal(await page.evaluate(async()=>{const res=await run;result.cards.splice(-2);return res.rolls.length;}),4);
        assert.equal(await hits.count(),2);

        await page.evaluate(()=>{
            window.privateRoll=true;
            canvas.ready=false;
            canvas.tokens.controlled=[];
            start();
        });
        assert.equal(await button('pay').isDisabled(),true);
        if (process.env.FANTIK_PREVIEW) await panel.screenshot({path:'output/playwright/manual.png'});
        await button('card').click();
        assert.deepEqual(await page.evaluate(async () => [(await run).rolls.length,result.writes.length,result.cards.length]),[0,1,4]);
        await page.evaluate(()=>{
            window.foundry={dice:{terms:{RollTerm:{fromData:data=>data}}}};
            game.modules.set('dice-so-nice',{active:true});
            game.dice3d={showForRoll:async roll=>{
                result.throws.push(roll);
                if(result.throws.length===1) await new Promise(resolve=>{window.release=resolve;});
            }};
            start({count:3,bonus:0});
        });
        await button('none').click();
        await page.waitForFunction(()=>window.release);
        assert.equal(await page.evaluate(()=>result.cards.length),4);
        assert.equal(await page.evaluate(()=>api.sequence({name:'Scorching Ray',damage:'2d6',damageType:'fire'})),null);
        await page.evaluate(()=>window.release());
        assert.deepEqual(await page.evaluate(async () => {
            const {message} = await run;
            return [result.cards.length,result.throws.length,message.flags['dice-so-nice'].skip,
                message.rolls.length,result.throws[0].dice.map(d=>d.faces),
                message.rolls.every((r,i)=>r.dice[0]!==result.throws[0].dice[i])];
        }),[5,1,true,6,[20,6,20,6,20,6],true]);

        // Physical throws are grouped in phases. Only the resolved second d20 is a crit.
        await page.evaluate(()=>{
            const create = ChatMessage.create;
            window.phases=[];
            window.skins=[];
            window.removed=[];
            game.messages=new Map();
            foundry.utils={randomID:()=>String(phases.length+1)};
            window.ChatMessage=class {
                constructor(data){
                    // Foundry 14's ArrayField(JSONField) cleans the source array in place.
                    Object.assign(this,data,{rolls:[...data.rolls]});
                    data.rolls.forEach((r,i)=>{data.rolls[i]=JSON.stringify(r);});
                }
                static applyRollMode() {}
                static getSpeaker(){return {};}
                static async create(data) {
                    if (Array.isArray(data)) return create(data.map(d=>new ChatMessage(d)));
                    data=new ChatMessage(data);
                    if (!data._id) return create(data);
                    skins.push(data.rolls.map(r=>r.dice[0].options?.colorset ?? r.dice[0].options?.appearance?.texture));
                    phases.push(data.rolls.map(r=>r.dice[0].number));
                    const msg={...data,getFlag:()=>({state:'pending'}),delete:async()=>removed.push(data._id)};
                    const final=data.rolls.map((r,i)=>{
                        if (phases.length!==1 || i!==1) return r;
                        const crit=Object.assign(new Roll(r.formula,{},r.options),r,{isCritical:true,total:26});
                        crit.dice=[{faces:20,results:[{result:20}]}];
                        return crit;
                    });
                    game.messages.set(data._id,{rolls:final});
                    setTimeout(()=>Hooks.call('diceSoNiceRollComplete',data._id),0);
                    return msg;
                }
            };
            game.dice3d.pendingThrows={shouldStampInteractive:msg=>msg.rolls.length>0};
            start({count:3,bonus:6,diceStyle:{attack:{dsn:'ice'},damage:{dsn:{texture:'fire'}}}});
        });
        await button('none').click();
        assert.deepEqual(await page.evaluate(async()=>{
            const {message,rows} = await run;
            return [phases,removed,result.throws.length,rows.map(r=>message.rolls[r.damageRoll].total),
                message.rolls.map(r=>r.dice[0].faces),result.cards.length];
        }),[[[1,1,1],[2,4,2]],['1','2'],1,[7,14,7],[20,6,20,6,20,6],6]);
        assert.deepEqual(await page.evaluate(()=>skins),[['ice','ice','ice'],['fire','fire','fire']]);

        // Public DSN with interactive throws disabled still constructs a probe ChatMessage.
        await page.evaluate(()=>{
            window.probes=0;
            result.modes=[];
            game.dice3d.pendingThrows.shouldStampInteractive=msg=>{
                if (msg.rolls.every(r=>r instanceof Roll)) probes++;
                return false;
            };
            start({name:'Chromatic Orb',count:3,bonus:6});
        });
        await button('none').click();
        assert.deepEqual(await page.evaluate(async()=>{
            const {rolls,rows,complete} = await run;
            return [complete,probes,result.modes.length,result.throws.length,result.cards.length,
                rolls.every(r=>r instanceof Roll),rows.map(r=>rolls[r.damageRoll].total)];
        }),[true,1,3,2,7,true,[7,14,7]]);
        await page.evaluate(()=>{
            canvas.ready=true;
            game.modules.set('midi-qol',{active:true});
            canvas.tokens.placeables[0].actor.system.attributes.ac.value=null;
            start({count:3,bonus:6});
        });
        await page.mouse.click(100,100);
        await page.mouse.click(250,100);
        await page.mouse.click(250,100);
        assert.deepEqual(await page.evaluate(async()=>{
            const {messages,rolls}=await run;
            return [result.throws.length,result.throws.at(-1).dice.length,rolls.length,
                messages.map(m=>[m.rolls.length,m.flags['dice-so-nice'].skip])];
        }),[3,6,6,[[2,true],[4,true]]]);
        assert.deepEqual(await hits.locator('span').allTextContents(),['?','?','?']);
        assert.deepEqual(await totals.allTextContents(),['0','0']);
        assert.equal(await apply.first().isDisabled(),true);
        await choose('r0');
        assert.deepEqual(await totals.allTextContents(),['7','0']);
        assert.equal(await page.evaluate(()=>result.applied.length),3);
        await apply.first().click();
        assert.deepEqual(await page.evaluate(()=>result.applied.slice(3)),[['A',7,'r0']]);

        // Same cast, no GM overlay. The dice and their tooltips stay inspectable.
        for (const illustrated of [true,false]) {
            await page.evaluate(illustrated=>{
                result.modes=[];
                start({...exampleOptions,bonus:6,buttons:[],renderCard:illustrated ? exampleOptions.renderCard : undefined});
            },illustrated);
            for (let i=0;i<3;i++) await page.mouse.click(100,100);
            assert.deepEqual(await page.evaluate(async()=>{
                const {message}=await run;
                return [message.flags['fantik-automations'].spellCard.buttons, message.rolls.length,
                    result.throws.at(-1).dice.map(d=>d.options.appearance.background)];
            }),[[],6,['#261e1c','#c93214','#261e1c','#c93214','#261e1c','#c93214']]);
            assert.equal(await page.locator('article button,article [data-fantik-chain-controls],article [data-fantik-hit]').count(),0);
            assert.equal(await page.locator('article a[data-tooltip-html]').count(),6);
            assert.equal(await page.locator('article img').count(),Number(illustrated));
            if (process.env.FANTIK_PREVIEW) await page.locator('article').screenshot({path:'output/playwright/'+(illustrated?'readonly':'plain')+'.png'});
        }
        await page.evaluate(()=>{
            canvas.tokens.placeables[0].actor.system.attributes.ac.value=12;
            start({count:2,bonus:6,buttons:['healing']});
        });
        await page.mouse.click(100,100);
        await page.mouse.click(100,100);
        await page.evaluate(async()=>{await run;});
        assert.equal(await apply.count(),0);
        assert.equal(await page.locator('article [data-kind=healing] b').textContent(),'14');
        await page.evaluate(()=>start({count:1,bonus:6,buttons:['healing','damage','healing']}));
        await page.mouse.click(100,100);
        await page.evaluate(async()=>{await run;});
        assert.deepEqual(await page.locator('article [data-kind]').evaluateAll(nodes=>nodes.map(n=>n.dataset.kind)),['healing','damage']);
        await assert.rejects(page.evaluate(()=>api.sequence({damage:'1d6',damageType:'fire',buttons:['bad']})),/buttons/);
        assert.equal(await page.evaluate(()=>result.writes.length),1);
        assert.deepEqual(errors,[]);
    } finally { await browser.close(); }
});
