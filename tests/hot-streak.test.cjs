const {test} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const source = fs.readFileSync(path.join(__dirname, '../scripts/automations/hot-streak/hotStreak.js'), 'utf8')
    .replace(/^import .*;\r?\n/gm, '')
    .replace(/\bexport /g, '');

function setup(enabled = true) {
    const caster = {
        id: 'caster1',
        uuid: 'Actor.caster1',
        documentName: 'Actor',
        items: [{name: 'Hot Streak', system: {identifier: 'hot-streak'}, flags: {}}]
    };
    const plainCaster = {
        id: 'caster2',
        uuid: 'Actor.caster2',
        documentName: 'Actor',
        items: []
    };
    const deleted = [];
    const created = [];
    const target = {
        uuid: 'Actor.goblin1',
        isOwner: true,
        effects: [],
        getActiveTokens: () => [],
        deleteEmbeddedDocuments: async (_type, ids) => {
            deleted.push(...ids);
            target.effects = target.effects.filter(e => !ids.includes(e.id));
        },
        createEmbeddedDocuments: async (_type, docs) => {
            const added = docs.map((d, i) => ({...d, id: `ef-${created.length + i + 1}`, disabled: false}));
            created.push(...added);
            target.effects.push(...added);
            return added;
        }
    };
    const actors = new Map([[caster.id, caster], [plainCaster.id, plainCaster]]);
    const context = {
        console,
        btoa: s => Buffer.from(s, 'utf8').toString('base64'),
        MODULE_ID: 'fantik-automations',
        registry: {isEnabled: id => id === 'hot-streak' && enabled},
        game: {
            actors: {get: id => actors.get(id) ?? null},
            modules: {get: () => null},
            user: {id: 'gm', isGM: true},
            users: {activeGM: {id: 'gm'}}
        },
        fromUuidSync: uuid => uuid === caster.uuid ? caster : null,
        Hooks: {on() {}},
        setTimeout,
        clearTimeout
    };
    vm.runInNewContext(source + '\nglobalThis.api = {hasHotStreak, onPreCalculateDamage, onApplyDamage, readIgniteStacks, igniteIconUri};', context);
    return {api: context.api, caster, plainCaster, target, deleted, created, game:context.game};
}

test('a synthetic caster takes precedence over its base world actor', () => {
    const {api, caster, target, game} = setup();
    const token = {actor:{...caster,items:[],uuid:'Scene.s.Token.t.Actor.caster1'}};
    game.scenes = new Map([['s',{tokens:new Map([['t',token]])}]]);
    const options = {origin:{speaker:{actor:caster.id,scene:'s',token:'t'}}};
    api.onPreCalculateDamage(target,[{type:'fire',value:10}],options);
    assert.equal(options.ignore,undefined);
});

test('applying one attack from a chain only counts its own fire roll', async () => {
    const {api, caster, target, created} = setup();
    const origin = {
        speaker:{actor:caster.id},
        rolls:['fire','cold','fire'].map(type => ({total:7, options:{type}})),
        flags:{'fantik-automations':{spellCard:{attacks:[0,1,2].map(i => ({id:'r'+i,damageRoll:i}))}}}
    };
    await api.onApplyDamage(target,7,{origin,fantikEntryId:'r1'});
    assert.equal(created.length,0);
    await api.onApplyDamage(target,7,{origin,fantikEntryId:'r2'});
    assert.equal(created[0].name,'Горіння · 1d4');
});

test('Fire Mastery ignores Fire Resistance for Hot Streak casters on fire damage only', () => {
    const {api, caster, plainCaster, target} = setup();
    const fireOpts = {origin: {speaker: {actor: caster.id}}};
    api.onPreCalculateDamage(target, [{type: 'fire', value: 18}], fireOpts);
    assert.ok(fireOpts.ignore?.resistance?.has('fire'));

    const coldOpts = {origin: {speaker: {actor: caster.id}}};
    api.onPreCalculateDamage(target, [{type: 'cold', value: 18}], coldOpts);
    assert.equal(coldOpts.ignore, undefined);

    const otherOpts = {origin: {speaker: {actor: plainCaster.id}}};
    api.onPreCalculateDamage(target, [{type: 'fire', value: 18}], otherOpts);
    assert.equal(otherOpts.ignore, undefined);
});

test('Ignite stacks from any fire spell (Fireball + Scorching Ray) and replaces old effect cleanly', async () => {
    const {api, caster, target, deleted, created} = setup();

    // 1. Fireball (1 fire roll) -> Горіння · 1d4
    const fireballMsg = {speaker: {actor: caster.id}, rolls: [{options: {type: 'fire'}, total: 28}], flags: {}};
    await api.onApplyDamage(target, 28, {origin: fireballMsg});
    assert.equal(created.length, 1);
    assert.equal(created[0].name, 'Горіння · 1d4');
    assert.equal(created[0].duration?.rounds, 100);
    assert.ok(created[0].img.startsWith('data:image/svg+xml;base64,'));
    const svg1 = Buffer.from(created[0].img.split(',')[1], 'base64').toString('utf8');
    assert.ok(svg1.includes('>1</text>'));

    // 2. Scorching Ray (4 hitting fire rolls) -> deletes 1d4, applies Горіння · 5d4
    const rayMsg = {
        speaker: {actor: caster.id},
        rolls: [
            {options: {type: 'fire'}, total: 7},
            {options: {type: 'fire'}, total: 9},
            {options: {type: 'fire'}, total: 6},
            {options: {type: 'fire'}, total: 12}
        ],
        flags: {}
    };
    await api.onApplyDamage(target, 34, {origin: rayMsg});
    assert.deepEqual(deleted, ['ef-1']);
    assert.equal(target.effects.length, 1);
    assert.equal(target.effects[0].name, 'Горіння · 5d4');
    assert.equal(api.readIgniteStacks(target), 5);
});

test('Burning turn tick does not self-stack Ignite, and 0 damage does not stack', async () => {
    const {api, caster, target, created} = setup();
    const tickMsg = {
        speaker: {actor: caster.id},
        rolls: [{options: {type: 'fire'}, total: 10}],
        flags: {'fantik-automations': {hotStreakTick: {stacks: 5, casterUuid: caster.uuid}}}
    };
    await api.onApplyDamage(target, 10, {origin: tickMsg});
    assert.equal(created.length, 0);

    // Fire Mastery still ignores Fire Resistance on the Burning tick itself!
    const tickOpts = {origin: tickMsg};
    api.onPreCalculateDamage(target, [{type: 'fire', value: 10}], tickOpts);
    assert.ok(tickOpts.ignore?.resistance?.has('fire'));

    // 0 damage applied (e.g. immunity) -> no Ignite stack
    const fireMsg = {speaker: {actor: caster.id}, rolls: [{options: {type: 'fire'}, total: 12}], flags: {}};
    await api.onApplyDamage(target, 0, {origin: fireMsg});
    assert.equal(created.length, 0);
});
