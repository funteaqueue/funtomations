// Test-only consumers of the 0.9.5 public API. No new module methods or live macros.
// Slot, element and confirmation inputs stand in for spell-specific dialogs.
const api = () => game.modules.get('fantik-automations').api;
const tiers = actor => 1 + [5, 11, 17].filter(n => actor.system.details.level >= n).length;

export function eldritchBlast() {
    return api().attacks.sequence({
        name:'Eldritch Blast', baseLevel:0, range:120,
        count:({actor}) => tiers(actor), damage:'1d10', damageType:'force'
    });
}

// Independent, automatically hitting darts. This trial uses one d4 per dart.
export async function magicMissile({level=1, spend=true}) {
    const {cast, targeting, dice, spellCards} = api();
    const ctx = await cast.resolve({name:'Magic Missile', baseLevel:1});
    if (!ctx) return;
    const choice = await targeting.queue(ctx, {count:level+2, range:120});
    if (!choice) return;
    const targets = choice.assignments.map(a => a.target);
    if (!targets.length) targets.push(...Array(choice.count).fill(null));
    if (spend && await cast.consume(ctx,'spell'+level) !== 'spent') return;
    const rolls = await dice.resolveBatch(targets.map(()=>dice.damage('1d4 + 1',{type:'force'})),ctx);
    // A generic damage card aggregates its rolls. Partition by UUID before publishing.
    const groups = new Map();
    targets.forEach((target,i)=>{
        const key = target?.document.uuid;
        if (!groups.has(key)) groups.set(key,{target,damageRolls:[]});
        groups.get(key).damageRolls.push(rolls[i]);
    });
    for (const {target,damageRolls} of groups.values()) {
        const data = spellCards.buildCardData({caster:ctx.actor,casterToken:ctx.token,
            targets:target ? [target] : [],damageRolls,content:ctx.name});
        // resolveBatch already showed the dice. createCard would show them again.
        data.flags['dice-so-nice'] = {skip:true};
        await ChatMessage.create({...data,...ctx.privacy});
    }
}

// The next target depends on the previous roll and the user's confirmation.
// Only test public casts here. Keep each step's damage isolated in its own message.
export async function chromaticOrb({level=1, element='lightning', confirmJump}) {
    const {cast, targeting, dice, spellCards} = api();
    const ctx = await cast.resolve({name:'Chromatic Orb',baseLevel:1});
    if (!ctx) return;
    // A caster-centered range for the entire queue would reject legal second targets.
    const choice = await targeting.queue(ctx,{count:level+1,allowRepeatedTargets:false});
    if (!choice?.assignments.length) return;
    const plan = choice.assignments;
    const inRange = ({target},index) => {
        const origin = index ? plan[index-1].target : ctx.token;
        return !origin || canvas.grid.measurePath([origin.center,target.center]).distance <= (index?30:90);
    };
    if (!plan.every(inRange)) return 'out-of-range';
    const info = dice.attackData(ctx);
    if (!info || await cast.consume(ctx,'spell'+level) !== 'spent') return;
    for (const [index,{target}] of plan.entries()) {
        if (!inRange(plan[index],index)) return 'out-of-range';
        let attack = await dice.attack(info).evaluate();
        const physical = dice.isInteractive([attack],ctx);
        if (physical) attack = await dice.resolve(attack,ctx);
        let damage = dice.damage((level+2)+'d8',{
            type:element,critical:attack.isCritical
        });
        if (physical) damage = await dice.resolve(damage,ctx);
        else [attack,damage] = await dice.resolveBatch([attack,damage],ctx);
        const data = spellCards.buildCardData({caster:ctx.actor,casterToken:ctx.token,
            targets:[target],damageRolls:[damage],content:ctx.name+' '+dice.tooltip(attack)});
        data.flags['dice-so-nice'] = {skip:true};
        await ChatMessage.create({...data,...ctx.privacy});
        const values = damage.dice.filter(d=>d.faces===8).flatMap(d=>d.results)
            .filter(r=>r.active!==false && !r.discarded).map(r=>r.result);
        if (index+1===plan.length || dice.natural(attack)===1) break;
        if (!await confirmJump(target,new Set(values).size < values.length)) break;
    }
}

export async function tollTheDead({manualWounded}) {
    const {cast, targeting, dice, spellCards} = api();
    const ctx = await cast.resolve({name:'Toll the Dead',baseLevel:0});
    if (!ctx) return;
    const choice = await targeting.queue(ctx,{count:1,range:60});
    if (!choice) return;
    const target = choice.assignments[0]?.target;
    let wounded = manualWounded;
    if (target) {
        try {
            wounded = await spellCards.getWounded({
                targetUuid:target.document.uuid,actorUuid:ctx.actor.uuid,sceneId:canvas.scene.id
            });
        } catch (error) {
            if (typeof manualWounded !== 'boolean') throw error;
        }
    }
    if (typeof wounded !== 'boolean') return 'manual-required';
    const roll = await dice.damage(tiers(ctx.actor)+(wounded?'d12':'d8'),{type:'necrotic'}).evaluate();
    return spellCards.createCard({caster:ctx.actor,casterToken:ctx.token,content:ctx.name,
        targets:target?[target]:[],save:{ability:'wis',dc:ctx.dc,onSave:'none'},damageRolls:[roll]});
}
