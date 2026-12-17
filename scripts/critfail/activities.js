// Epic Legacy Core Rulebook. Separate choices and later turns are separate rolls.
// Never apply a condition, HP loss, healing from damage, or a kill automatically.
const part = (formula, types) => {
    const dice = /^(\d+)d(\d+)(?:\+(.+))?$/.exec(formula);
    return {types: types.split('|'), ...(dice
        ? {number: Number(dice[1]), denomination: Number(dice[2]), bonus: dice[3] ?? ''}
        : {custom: {enabled: true, formula: String(formula)}})};
};
const save = (ability, formula, type, onSave = 'none', name = '') => ({
    type: 'save', name: name || 'Рятівний кидок · ' + ability.toUpperCase(),
    save: {ability: [ability], dc: {calculation: 'spellcasting'}},
    damage: {onSave, parts: formula ? [part(formula,type)] : []}
});
const half = (a,f,t,n) => save(a,f,t,'half',n);
const attack = (f,t,ranged=false) => ({
    type: 'attack', name: ranged ? 'Дальня атака' : 'Ближня атака',
    attack: {type: {value: ranged ? 'ranged' : 'melee', classification: 'spell'}},
    damage: {includeBase: false, parts: f ? [part(f,t)] : []}
});
const damage = (f,t,name='Шкода') => ({type:'damage', name, damage:{parts:[part(f,t)]}});
const heal = (f,name) => ({type:'heal', name, healing:part(f,'healing')});
const roll = (formula,name) => ({type:'utility',name,roll:{formula,visible:true,prompt:false}});
const card = {type:'utility', name:'Накласти'};
const rules = {
    Blackout: [save('cha'),save('wis')],
    Hellball: [damage('200','elarcane')],
    Obsolescence: [half('con','100','necrotic','Початкова шкода'),damage('100','necrotic','Додатково за раунд')],
    'Prismatic Weapon': [card, damage('10d6','fire|acid|lightning|poison|cold|elarcane','Колір'),save('con')],
    Traumatize: [attack(),save('wis')],
    'Antimagic Ray': [card,roll('1d20 + @mod','Перевірка · СК 24 / 28')],
    'Arboreal Metamorphosis': [save('con')],
    Bloodbane: [save('con','20d8','necrotic')],
    Caldera: [half('con','20d8','fire'),damage('2d8','fire','Приріст за раунд')],
    Catastrophe: [attack()],
    'Celestial Tempest': [
        card, {...half('dex','5d10','elrighteous|elvile','Блискавка'),
            damage:{onSave:'half',parts:[part('5d10','elrighteous|elvile'),part('5d10','lightning')]}},
        damage('4d6','radiant|necrotic','Опади'),damage('5','bludgeoning','Предмети')
    ],
    'Crimson Winds of Havoc': [half('str','20d6','slashing'),damage('120','slashing','Споруди та предмети')],
    'Crown of Vermin': [card,damage('25','piercing')],
    Determinism: [card,save('wis')],
    'Dimensional Mastery': [card,save('cha')],
    Dreamscape: [save('int')],
    'Energy Renewal': [card,heal('3d8','За рівень комірки'),heal('10d10','Завершення')],
    'Enigma Masque': [save('int')],
    Enslave: [save('wis')],
    Equinox: [heal('20d10','Відновлення'),roll('20d10','Втрата ОЗ')],
    'Exalted Brand of Absolution': [attack(),damage('6d12','radiant','Кінець ходу')],
    'Flash Freeze': [half('con','10d10','cold')],
    Genesis: [heal('20d6','Відновлення'),heal('4d6','Наступні ходи')],
    'Hail of Deadly Blossoms': [half('con','40d8','poison'),half('wis','20d8','poison'),
        half('int','10d8','poison'),half('str','12d8','poison')],
    'Hideous Mandate': [save('wis'),{...save('con'),save:{ability:['con'],dc:{calculation:'',formula:'20'}}}],
    'Hungry Fissure': [save('dex')],
    Implosion: [damage('30d10','bludgeoning','Цілі, що пережили стискання')],
    'Kinetic Control': [save('str')],
    'Magic Bullet': [damage('100','force')],
    'Malevolent Fists of Spite': [card,attack('6d12+12','force'),half('dex','20d8','force','Вибух'),
        save('dex','20d8','force','none','Зіткнення'),save('con')],
    'Mera’s Miraculous Lightning Leap': [card,damage('10d10','lightning')],
    'Mortifying Apparition': [save('wis')],
    'Necrotic Cyst': [attack(),save('con'),damage('8d8','necrotic','За хід'),damage('20d6','necrotic','Розрив')],
    'Night Terror': [card,save('wis'),half('wis','8d6','psychic','Кошмар'),save('con')],
    'Obsidian Tombs': [save('dex')],
    'Phoenix Pyre': [save('dex')],
    'Planar Eviction': [attack('10d10','acid|cold|fire|lightning|necrotic|radiant'),
        damage('10d10','acid|cold|fire|lightning|necrotic|radiant','Наступний хід')],
    'Prismatic Deluge': [half('dex','120','fire','Червоний'),half('dex','80','acid','Оранжевий'),
        half('dex','40','lightning','Жовтий'),half('con','80','poison','Зелений'),half('con','80','cold','Синій'),
        save('con',null,null,'none','Індиго'),save('wis',null,null,'none','Фіолетовий')],
    'Pyroclastic Cannon': [save('dex','50d8','fire'),damage('10d8','fire','Лава')],
    'Release the Kraken': [card,attack('6d6','bludgeoning'),damage('12d6','bludgeoning','Кидок')],
    'Reverse Magic': [card,damage('10d6','elarcane','Вибух')],
    'Silent Scythe of Slaying': [attack('5d10+@mod','force')],
    'Sonic Boom': [half('con','20d6','thunder'),damage('20d6','thunder','Додаткова шкода')],
    'Sphere of Ultimate Destruction': [half('con','30d10','force'),save('str')],
    'Storm of Torment': [card,damage('10d6','psychic'),save('con')],
    'Temporal Stasis': [save('wis')],
    'Torrential Avalanche': [half('str','10d10','cold'),half('dex','30d10','cold')],
    Transmogrification: [card,save('wis')],
    'Venom Lance': [save('con'),roll('15d6 + 60','Зменшення максимуму ОЗ')],
    'Wall of Dissolution': [half('con','12d8','acid')],
    'Wave of Calamity': [save('con')],
    'Polar Ray': [attack('14d8','cold',true), save('con')]
};

export function activitiesFor(key, tier, id) {
    const list = rules[key] ?? [card];
    return Object.fromEntries(list.map((spec,i) => {
        const _id=id();
        const activity = {_id, sort:1000*i, ...structuredClone(spec),
            consumption:{spellSlot:!tier && i===0,targets:[],scaling:{allowed:false}}};
        if (i && !tier) activity.activation={type:'',override:true};
        return [_id,activity];
    }));
}
export const automated = Object.keys(rules);

