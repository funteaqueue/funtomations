import {labels,references,languages} from './terms.js';

const dict=new Map(Object.entries(labels).map(([k,v])=>[k.toLowerCase(),v]));
const get=(s,kind)=> (kind==='language' && languages[s.toLowerCase()]) ||
    labels[s] || dict.get(s.toLowerCase()) || references[s.toLowerCase()];
const stats={Strength:'Сили',Dexterity:'Спритності',Constitution:'Статури',Intelligence:'Інтелекту',Wisdom:'Мудрості',Charisma:'Харизми'};
const units={ft:'фт',feet:'фт',foot:'фт','ft.':'фт',mile:'миля',miles:'миль','min.':'хв','hr.':'год','lb.':'фнт','oz.':'унц.',gp:'зм',pp:'пм',ep:'ем',sp:'см',cp:'мм','y.o.':'р.',hours:'год',minutes:'хв',rounds:'раундів'};
const category={DG:'Тем. дар',D:'Мітка',G:'Заг.',O:'Походж.',FS:'Стиль',EB:'Епіч. дар',EL:'Епічна','FS:P':'Стиль П','FS:R':'Стиль Р'};
const counts={one:'1',two:'2',three:'3',four:'4',five:'5',six:'6',seven:'7',eight:'8'};
const ability=/\b(Str|Dex|Con|Int|Wis|Cha)\b/gi;
const types={skill:'навички',tool:'інструменти',weapon:'види зброї',language:'мови',armor:'обладунки',saving:'рятівні кидки'};
function term(v,kind) {
    if(kind==='feat' && category[v]) return category[v];
    if(kind==='language' && languages[v.toLowerCase()]) return languages[v.toLowerCase()];
    if(kind==='item' && v==='Bonus') return 'Бонус';
    const direct=get(v,kind);
    if(typeof direct==='string') return /^[A-Z]{3}$/.test(v)&&/^(STR|DEX|CON|INT|WIS|CHA)$/.test(v)?direct.toUpperCase():direct;
    return v;
}
const statLabels={
    'Res.':'Опір','Imm.':'Імунітет','Vuln.':'Вразливість','DC':'КС','Failure or Success':'Провал або успіх',
    'AC':'КО','HP':'ОЗ','Init.':'Ініц.','PB':'БМ','XP':'Досвід',
    'Understands the languages you know':'Розуміє відомі вам мови',
    'Understands the languages you speak':'Розуміє мови, якими ви розмовляєте',
    'Melee Attack Roll':'Кидок ближньої атаки','Ranged Attack Roll':'Кидок дальньої атаки',
    'Melee or Ranged Attack Roll':'Кидок ближньої або дальньої атаки',
    'Melee Weapon Attack':'Ближня атака зброєю','Ranged Weapon Attack':'Дальня атака зброєю',
    'Melee or Ranged Weapon Attack':'Ближня або дальня атака зброєю',
    'Melee Spell Attack':'Ближня атака закляттям','Ranged Spell Attack':'Дальня атака закляттям',
    'Hit':'Влучання','Miss':'Промах','Failure':'Провал','Success':'Успіх','Success or Failure':'Успіх або провал',
    'Damage Resistances':'Опір пошкодженням','Damage Immunities':'Імунітет до пошкоджень',
    'Damage Vulnerabilities':'Вразливість до пошкоджень','Condition Immunities':'Імунітет до станів',
    'At Will':'За бажанням','At will':'За бажанням','Summoned By':'Прикликано закляттям',
    'Legendary Resistance':'Легендарна стійкість','Proficiency Bonus':'Бонус майстерності'
};
function monsterText(value){
    const legendary=/^Legendary Action Uses: (\d+)(?: \((\d+) in Lair\))?\. Immediately after another creature['’]s turn, .+ can expend a use to take one of the following actions\. .+ regains all expended uses at the start of each of .+ turns\.$/.exec(value);
    if(legendary)return 'Використання легендарних дій: '+legendary[1]+(legendary[2]?' ('+legendary[2]+' у лігві)':'')+'. Одразу після ходу іншої істоти можна витратити одне використання, щоб виконати одну з наведених дій. Усі витрачені використання відновлюються на початку кожного власного ходу.';
    const classic=/^.+ can take (\d+) legendary actions?(?: \(or (\d+) when in \w+ lair\))?, choosing from the options below\. Only one legendary action can be used at a time and only at the end of another creature['’]s turn\. .+ regains spent legendary actions at the start of \w+ turn\.$/.exec(value);
    if(classic)return 'Кількість легендарних дій: '+classic[1]+(classic[2]?' ('+classic[2]+' у лігві)':'')+'. За раз можна виконати лише одну з наведених легендарних дій і лише наприкінці ходу іншої істоти. Витрачені легендарні дії відновлюються на початку власного ходу.';
    if(value.startsWith('Variant: '))return 'Варіант: '+value.slice(9);
    if(value.endsWith(' DC'))return value.replace(/(?:КС [^.]*) DC$/,s=>s.slice(0,-3)).replace(/ DC$/,' КС');
    if(/[,;]|\b(?:resistance|immunity)\b/.test(value)&&value.length<130&&/\b(?:Acid|Bludgeoning|Cold|Fire|Force|Lightning|Necrotic|Piercing|Poison|Psychic|Radiant|Slashing|Thunder)\b/i.test(value))
        return value.replace(/\b(?:Acid|Bludgeoning|Cold|Fire|Force|Lightning|Necrotic|Piercing|Poison|Psychic|Radiant|Slashing|Thunder)\b/gi,x=>term(x));
    const key=value.replace(/:$/,'');
    if(Object.hasOwn(statLabels,key))return statLabels[key]+value.slice(key.length);
    if(/^Cantrips \(at will\):$/i.test(value))return 'Замовляння (за бажанням):';
    const slots=/^(\d+)(?:st|nd|rd|th) level \((\d+) slots?\):$/i.exec(value);
    if(slots)return slots[1]+'-е коло ('+slots[2]+' '+(slots[2]==='1'?'чарунка':+slots[2]<5?'чарунки':'чарунок')+'):';
    const daily=/^(\d+)\/day( each)?:$/i.exec(value);
    if(daily)return daily[1]+'/день'+(daily[2]?' кожне':'')+':';
    if(/^\d+ \(XP /.test(value))return value.replace('XP ','досвід ').replace(', or ',', або ').replace(' in lair',' у лігві');
    if(/^\d+ \(\d+ with$/.test(value))return value.replace(' with',' з');
    const save=/^(Strength|Dexterity|Constitution|Intelligence|Wisdom|Charisma) Saving Throw(:?)$/.exec(value);
    if(save)return 'Рятівний кидок '+stats[save[1]]+save[2];
    const size=/^(Tiny|Small|Medium|Large|Huge|Gargantuan) ([A-Za-z]+)(.*)$/i.exec(value);
    if(size)return term(size[1])+' '+term(size[2]).toLowerCase()+size[3]
        .replace(/\(([^)]+)\)/g,(_,v)=>'('+(v==='Any Race'?'будь-який народ':term(v).toLowerCase())+')')
        .replace(/, (.+)$/,(_,v)=>', '+(/^any alignment$/i.test(v)?'будь-який світогляд':translate(v).toLowerCase()));
    const text=value.replace(/the spell['’]s level/gi,'коло закляття')
        .replace(/for each spell level above (\d+)/gi,'за кожне коло закляття понад $1-е')
        .replace(/your proficiency bonus/gi,'ваш бонус майстерності')
        .replace(/\bPassive Perception\b/gi,'Пасивне сприйняття')
        .replace(/\b(Climb|Fly|Swim|Burrow) (?=\d)/gi,k=>({climb:'лазіння ',fly:'політ ',swim:'плавання ',burrow:'риття '})[k.trim().toLowerCase()])
        .replace(/(\d+) ft\./gi,'$1 фт.')
        .replace(/\((Wasp|Spider|Centipede) only\)/gi,(_,v)=>'(лише '+({wasp:'оса',spider:'павук',centipede:'сороконіжка'})[v.toLowerCase()]+')');
    if(text!==value)return text;
}
const previewLabels={
    'Hit Point Die:':'Кістка здоров’я:', 'Hit Points at Level 1:':'Очки здоров’я на 1-му рівні:',
    'Curse':'Прокляття','Blessing':'Благословення','Charm':'Чари',
    'You start with the following items, plus anything provided by your background.':'Ви отримуєте таке початкове спорядження на додачу до спорядження від передісторії.',
    'Alternatively, you may start with':'Натомість ви можете отримати','gp to buy your own equipment.':'зм і самостійно придбати спорядження.',
    'daggers':'кинджали','darts':'дротики','slings':'пращі','quarterstaffs':'бойові посохи','light crossbows':'легкі арбалети',
    'arcane focus':'магічний фокус',"explorer's pack":'набір мандрівника'
};
export function translate(v,kind='') {
    if(!v||!/[a-z]/i.test(v)||v.length>500||v==='UA'||v==='EN'||v==='English') return v;
    let m;
    if(kind==='preview'){
        if(Object.hasOwn(previewLabels,v))return previewLabels[v];
        if((m=/^Level (\d+): (.+)$/.exec(v)))return 'Рівень '+m[1]+': '+m[2];
        if(/^per .+ level$/i.test(v))return 'за кожен рівень класу';
        if(/^Hit Points per additional .+ Level:$/.test(v))return 'Очки здоров’я за кожен наступний рівень класу:';
        if((m=/^Choose (\d+):$/.exec(v)))return 'Виберіть '+m[1]+':';
        if((m=/^(or )?(\([a-z]\)) an?$/i.exec(v)))return (m[1]?'або ':'')+m[2];
        if(v==='Minor Tier'||v==='Major Tier')return term(v.split(' ')[0])+' ранг';
        if(/^(Weapon|Armor)(?:$| \(|, )/.test(v)){
            const [type,...rest]=v.split(', ');
            return [type.replace(/^(Weapon|Armor)\b/,x=>x==='Weapon'?'Зброя':'Обладунок'),...rest.map(x=>term(x))].join(', ');
        }
    }
    if(kind==='monster'){const text=monsterText(v);if(text)return text;}
    if((m=/^(Strength|Dexterity|Constitution|Intelligence|Wisdom|Charisma) ([+-]\d+)$/.exec(v)))return term(m[1])+' '+m[2];
    if(v==='(a) Any +2 (b) Any 2 +1')return 'Одна +2 або дві по +1';
    if((m=/^Any (\d+) ([+-]\d+)$/.exec(v)))return 'На вибір '+m[1]+' по '+m[2];
    if((m=/^(.*) \(Filter: (.+)\)$/.exec(v)))return m[1]+' (Фільтр: '+term(m[2])+')';
    if((m=/^Magic Item Table ([A-Z])$/.exec(v)))return 'Таблиця магічних предметів '+m[1];
    if((m=/^([^|]+)(\|[-\w]+)$/.exec(v)))return translate(m[1],kind)+m[2];
    if((m=/^(\+\d+) (.+)$/.exec(v)))return m[1]+' '+term(m[2]);
    if((m=/^(.+) Barding$/.exec(v)))return term(m[1])+' для верхової тварини';
    if(kind==='spell'&&v==='Tier') return 'Епічне коло';
    if(kind==='spell'&&(m=/^Tier ([123])$/.exec(v))) return 'Епічне коло '+m[1];
    if(kind==='spell'&&(m=/^(?:Level (1[012])|(1[012])th[- ]level)(.*)$/i.exec(v)))
        return 'Епічне коло '+(Number(m[1]||m[2])-9)+(m[3]?' '+translate(m[3].trim(),kind):'');
    if(Object.hasOwn(labels,v)) return term(v,kind);
    if(v.endsWith(':')&&Object.hasOwn(labels,v.slice(0,-1))) return term(v.slice(0,-1),kind)+':';
    if((m=/^(?:Level |Tier |Епічне коло )(\d+) ([a-z]+)(?: \((ritual|rit\.)\))?$/i.exec(v)) && get(m[2]))
        return (/^Level/i.test(v)?'Рівень ':'Епічне коло ')+m[1]+' · '+term(m[2])+(m[3]?' (ритуал)':'');
    if((m=/^([a-z]+) Cantrip( \(ritual\))?$/i.exec(v))&&get(m[1]))return 'Замовляння · '+term(m[1])+(m[2]?' (ритуал)':'');
    if((m=/^(\d+)(?:st|nd|rd|th)-level ([a-z]+)( \(ritual\))?$/i.exec(v))&&get(m[2]))return m[1]+'-й рівень · '+term(m[2])+(m[3]?' (ритуал)':'');
    if((m=/^(\d+)\s+years old$/i.exec(v)))return m[1]+' р.';
    if((m=/^(.+?) \((.+?)\) Level (\d+)$/.exec(v)))return term(m[1])+' ('+term(m[2])+') · рівень '+m[3];
    if((m=/^(?:Skill|Language) Proficiency: (.+)$/.exec(v)))return term(v.split(':')[0])+': '+term(m[1],v.startsWith('Language')?'language':'');
    if((m=/^(.+?) - (Common|Uncommon|Rare|Very Rare|Legendary)$/i.exec(v)))return term(m[1])+' — '+term(m[2]);
    if((m=/^(.+?) \(Prerequisites?: (.*)\)$/.exec(v)))return term(m[1])+' (передумови: '+translate(m[2])+')';
    if((m=/^(.+? Feat) \(Передумови: (.*)\)$/.exec(v)))return term(m[1])+' (передумови: '+translate(m[2])+')';
    if((m=/^(.+?) Level (\d+)\+$/.exec(v))) return term(m[1])+' · рівень '+m[2]+'+';
    if((m=/^(Strength|Dexterity|Constitution|Intelligence|Wisdom|Charisma) (\d+\+)$/.exec(v)))return term(m[1])+' '+m[2];
    if((m=/^Increase your (Strength|Dexterity|Constitution|Intelligence|Wisdom|Charisma) score by (\d+), to a maximum of (\d+)\.$/.exec(v)))return 'Підвищте показник '+stats[m[1]]+' на '+m[2]+', щонайбільше до '+m[3]+'.';
    if((m=/^(Concentration, )?(?:up to )?(\d+) (rounds?|minutes?|hours?|days?)(.*)$/i.exec(v)))return (m[1]?'Концентрація, ':'')+(/up to/i.test(v)?'до ':'')+m[2]+' '+({round:'раунд.',minute:'хв',hour:'год',day:'дн.'})[m[3].toLowerCase().replace(/s$/,'')]+m[4];
    if(kind==='preview'&&(m=/^((?:V|S|M)(?:, (?:V|S|M))*)(.*)$/.exec(v)) && (!m[2]||m[2].startsWith(' (')))return m[1].replace(/V/g,'В').replace(/S/g,'С').replace(/M/g,'М')+m[2];
    if((m=/^(.*?)(?:\. )?Art credit: (.+)$/i.exec(v)))return (m[1]?term(m[1])+'. ':'')+'Автор ілюстрації: '+m[2];
    if(/^[а-яієї]/i.test(v)&&!v.includes('Charisma')&&!v.includes('Level'))return v;
    if((m=/^(.*?) \((Requires Attunement)\)$/.exec(v)))return term(m[1])+' (потребує налаштування)';
    if((m=/^Charactermancer \(Actor "(.+)"\)(: Select Sources)?$/.exec(v)))
        return 'Майстер персонажа «'+m[1]+'»'+(m[2]?' · вибір джерел':'');
    if((m=/^([123]:\s*)?(Choose Importer|Choose Data Source for|Configure and Import|Import|Filter\/Search for|Filter for|Choose Data Source|Search for|Find|Filter)(?: (.+?))?(\.\.\.)?$/.exec(v))) {
        const [,n,p,raw,end]=m;
        const title=raw?.replace(/^(?:a|an) /i,'').replace('Class and Subclass','Classes & Subclasses').replace('options and feature','Other Options & Features');
        const action={'Choose Data Source for':'Виберіть джерело','Filter/Search for':'Пошук і фільтри','Filter for':'Вибір','Find':'Пошук','Search for':'Пошук','Import':'Імпорт'}[p]??term(p);
        if(title) return (n??'')+action+' · '+term(title)+(end?'…':'');
        if(n) return n+term(p);
    }
    if((m=/^(Filter|Source|Class|Type|Subclass|Background|Level|Species|Race|Skill|Language|Alignment|Creature Type|School|Spell|Ability|Category|Size|Rarity|Item|Feat|Prerequisites?|Spellcasting|Damage Type|Spell Attack|Duration|Range|Components|Classes|Subclasses|Casting Time|Time|Ability Scores|Saving Throw|[A-Z][a-z]+): (.+)$/.exec(v)) && get(m[1]))
        return term(m[1])+': '+translate(m[2],m[1]==='Language'?'language':kind);
    if((m=/^(\d+)(st|nd|rd|th)( level|-level sp\.)?( \(rit\.\))?$/i.exec(v))) {
        const n=+m[1];
        const level=kind==='spell'&&n>=10&&n<=12?'Епічне коло '+(n-9):n+'-й'+(m[3]?' рівень':'');
        return level+(m[4]?' (рит.)':'');
    }
    if((m=/^Level (\d+)(\+)?(\s.*)?$/.exec(v)))return 'Рівень '+m[1]+(m[2]??'')+(m[3]??'');
    if((m=/^(.+?) Level(?: (\d+))?$/.exec(v))&&references[m[1].toLowerCase()])return term(m[1])+' · рівень'+(m[2]?' '+m[2]:'');
    if((m=/^(Strength|Dexterity|Constitution|Intelligence|Wisdom|Charisma) (Save|Check)$/.exec(v)))
        return (m[2]==='Save'?'Рятівний кидок ':'Перевірка ')+stats[m[1]];
    if((m=/^(Cantrips learned|Spells learned|Prepared|Learned|Total|Remaining|Total Spent|Known|Points|Selected):\s*(.*)$/i.exec(v)))
        return term(m[1])+': '+translate(m[2]);
    if((m=/^Choose (one|two|three|four|five|six|\d+) (Skill|Language|Tool|Weapon|Armor|Saving)(?: Throw)? Proficienc(?:y|ies):?$/i.exec(v)))
        return 'Виберіть володіння ('+(counts[m[1]]??m[1])+') · '+types[m[2].toLowerCase()]+':';
    if((m=/^From (.+?) choose one ability to increase by (\d+)(.+)$/.exec(v))) {
        const parts=m[1].split(/,\s*(?:and )?| and /).map(x=>term(x));
        return 'Розподіліть бонуси '+[m[2],...[...m[3].matchAll(/by (\d+)/g)].map(x=>x[1])].map(x=>'+'+x).join(', ')+' між різними характеристиками ('+parts.join(', ')+')';
    }
    if((m=/^(?:You have selected to learn|This box indicates you will learn) a (\d+)-level spell at this level\.$/.exec(v)))return 'На цьому рівні ви вивчите закляття '+m[1]+'-го рівня.';
    if((m=/^Select Equipment Group (\w+)$/.exec(v)))return 'Вибрати групу спорядження '+m[1];
    if((m=/^Dragonmarked House Renown (\d+)\+$/.exec(v)))return 'Слава в домі з міткою дракона '+m[1]+'+';
    if((m=/^(\S+) \(([+-]\d+|PHB'\d+)\)$/.exec(v)))return term(m[1])+' ('+m[2]+')';
    if((m=/^(.+?) (\[[^\]]+\]|\([+-]\d+\)|\((?:5[.0-9]*e\/\d+|[A-Z0-9'–-]+)\))$/i.exec(v)) && m[1]!==v)
        return translate(m[1],kind)+' '+(m[2]==='(Requires Attunement)'?'(Потребує налаштування)':m[2]);
    if((m=/^(Blue|Red) match mode/.exec(v)))return 'Поєднання '+(m[1]==='Blue'?'синіх':'червоних')+' фільтрів. І — усі, АБО — хоча б один, «Лише одне» — рівно один збіг.';
    if(v.startsWith('"AND" requires'))return 'І — мають збігтися всі фільтри. АБО — хоча б один. Власний режим дозволяє поєднати обидва способи.';
    if(v.startsWith('"Group AND"'))return 'У групі І — потрібен збіг усіх фільтрів. У групі АБО — достатньо одного.';
    if(v.startsWith('The total remaining gold'))return 'Доступна сума з урахуванням грошей на листі персонажа та початкового золота.';
    if(v.startsWith('If you wish to swap out learned spell'))return 'Тут можна змінити рівні вивчених заклять. Перевірте вибір за правилами свого класу, оскільки автоматичної перевірки немає.';
    if(v.includes('Con. modifier'))return v.replace(/(?:your )?Con\. modifier/g,'мод. Статури').replace(', or,', ' або');
    if((m=/^(.+?)\s*([.:])$/.exec(v))&&get(m[1]))return term(m[1],kind)+m[2];
    if((m=/^\((Str|Dex|Con|Int|Wis|Cha)\)$/i.exec(v)))return '('+term(m[1])+')';
    if((m=/^(?:Lawful|Neutral|Chaotic) (?:Good|Neutral|Evil)$/.exec(v)))return v.split(' ').map(x=>term(x)).join(' ');
    if((m=/^(.+?) \((.+)\)$/.exec(v))&&get(m[1]))return term(m[1],kind)+' ('+translate(m[2],kind)+')';
    const exact=term(v,kind);
    if(exact!==v) return exact;
    if(/^(?:\d+[-+.,]?)+\s|^\d+½|^[¼⅕½⅓]/.test(v) || /\d\s?(?:gp|sp|cp|pp|ep)\b/i.test(v)) {
        const unit=v.replace(/(\d\+?|[½¼⅕⅓])\s*(feet|foot|ft\.?|miles?|min\.|hr\.|lb\.|oz\.|gp|pp|ep|sp|cp|y\.o\.|hours|minutes|rounds)(?![a-z])/gi,(_,n,u)=>n+' '+units[u.toLowerCase()]);
        if(unit!==v)return unit;
    }
    if(/^(?:Lvl |Origin \(|Any\b|\(a\)|Str\b|Dex\b|Con\b|Int\b|Wis\b|Cha\b)/i.test(v)){
        return v.replace(/\bLvl (\d+)/g,'Рів. $1').replace(/\bOrigin /g,'Походж. ').replace(/\bAny\b/g,'Будь-яка').replace(ability,x=>term(x))
            .split(/(, | \+ |\/|; )/).map(x=>term(x,kind)).join('');
    }
    if(v.length<155&&/[,;/]/.test(v))return v.split(/(, |; |\/)/).map(x=>/^(, |; |\/)$/.test(x)||x===v?x:translate(x,kind)).join('');
    return v;
}

// Use original text as the key, including after an existing control is recycled.
// Only translate presentation nodes. Inputs, option values and filter IDs remain native.
const originals=new WeakMap(), kinds=new WeakMap(), mounted=new Map();
const skips='.fantik-epic-choices,.manc__window a[data-vet-page="feats.html"],.manc__window a[href*="feats.html#"],.fantik-import-language,script,style,textarea,[contenteditable=true],.ve-ui-sel2__disp-option,[class*="ve-source__"],.ve-fltr-src__spc-pill,.ve-rd__image-title';
function patch(node,key,uk,kind) {
    const value=key==='data'?node.data:node.getAttribute(key);
    if(!value || !value.trim()) return;
    const memo=originals.get(node);
    const prev=memo?.[key];
    if(prev?.last===value&&prev.uk===uk&&prev.kind===kind) return;
    const raw=prev?.last===value?prev.raw:value;
    if(!uk&&!prev) return;
    const clean=raw.trim().replace(/\s+/g,' ');
    const next=uk?translate(clean,kind):clean;
    if(next===clean&&!prev)return;
    const last=next===clean?raw:raw.replace(raw.trim(),()=>next);
    const saved=memo??{};
    saved[key]={raw,last,uk,kind};
    originals.set(node,saved);
    if(value===last)return;
    if(key==='data') node.data=last;
    else node.setAttribute(key,last);
}
function visit(el,uk,kind) {
    if(!el || el.matches(skips))return;
    // Content names belong to the source dictionaries, even when they
    // match a UI word such as Actor, Shield, Command or Light.
    if(el.matches('label[draggable] > .ve-col-9,.veapp__list-row-inner--lazy > span:nth-child(3),.manc__list-row > div:first-child,.ve-lst__wrp-cells > :nth-child(3),.veapp__list-row-hoverable > span.ve-col-3-2:first-of-type,.ve-stats h1'))return;
    const own=kinds.get(el)??(el.matches('.fantik-monster')?'monster':el.matches('.fantik-mancer-preview,.fantik-local-description')?'preview':kind);
    if(own==='skip')return;
    if(el.matches('option:not([value])'))return;
    if(el.matches('.ve-fltr__pill') && el.querySelector('.ve-fltr-src__spc-pill'))return;
    if(el.matches('.ve-fltr__mini-pill') && el.querySelector('.glyphicon-book,.glyphicon-bookmark')){
        if(el.hasAttribute('title'))patch(el,'title',uk,own);
        return;
    }
    if(el.matches('.imp-wiz__row') && !/^(Custom URL|Upload File|Власна адреса|Завантажити файл)$/.test(el.textContent.trim())) return;
    if(el.matches('.veapp__list-row') && el.closest('.imp-wiz__row-mode'))return;
    if(el.matches('.ve-ui-tab__wrp-tab-body')&&el.classList.contains('ve-hidden'))return;
    for(const attr of ['placeholder','title','aria-label']) if(el.hasAttribute(attr)) patch(el,attr,uk,own);
    for(const n of el.childNodes) {
        if(n.nodeType===3 && n.data.trim()) patch(n,'data',uk,own);
        else if(n.nodeType===1) visit(n,uk,own);
    }
}
function boxList(app) {
    const c=app._comp;
    return [...new Set([app._pageFilter, app._modalFilter?._pageFilter,
        c?._compSpell?._pageFilterSpells, c?._compSpell?._modalFilterSpells?._pageFilter,
        c?._compEquipment?._compEquipmentShopGold?._modalFilter?._pageFilter,
        c?._compFeat?._modalFilterFeats?._pageFilter,c?._compRace?._modalFilterRaces?._pageFilter,
        c?._compBackground?._modalFilterBackgrounds?._pageFilter,c?._compClass?._modalFilterClasses?._pageFilter
    ].map(f=>f?._filterBox).filter(Boolean))];
}
function filterTerms(f,context) {
    const kind=({'Languages':'language','Language Proficiencies':'language','Level':context,
        'Category':context==='feat'?'feat':'item','Bonus':'item'})[f.header]??'';
    if(f.__wrpFilter) kinds.set(f.__wrpFilter,kind);
    if(f.header==='Source')return;
    for(const sub of f._filters??[])filterTerms(sub,context);
    const title=translate(f.header??'').toLowerCase();
    for(const item of f._items??[]) {
        if(typeof item?.searchText!=='string') continue;
        const base=item.searchText.split(' || ')[0];
        const label=translate(base.replace(/\b\w/g,x=>x.toUpperCase()),kind).toLowerCase();
        if(title||label!==base) item.searchText=base+' || '+label+' '+title;
    }
}
function context(app) {
    return ({'feats.html':'feat','spells.html':'spell','items.html':'item'})[app._page]??'';
}
function observe(app,api,kind,filter=false) {
    const root=app.element;
    if(!root?.isConnected)return;
    const old=mounted.get(app);
    if(old?.root===root && old.kind===kind) {old.refresh();return;}
    old?.close();
    const c=app._comp;
    for(const tab of c?._tabs??[]) {
        if(tab.wrpTab)kinds.set(tab.wrpTab,({'Origin (Other)':'language','Equipment Shop':'item',Feats:'feat'})[tab.name]??'');
    }
    if(filter) api.mountToggle(app,true);
    let frame=0;
    const queue=new Set();
    function flush(){
        frame=0;
        if(!root.isConnected) return queue.clear();
        const uk=api.language()==='uk';
        if(filter)api.mountToggle(app,true);
        observer.disconnect();
        try {
            for(const el of queue) {
                if(!root.contains(el)||el.closest(skips))continue;
                let ancestor=el.parentElement,local=kind,covered=false,found=false;
                while(ancestor&&ancestor!==root.parentElement){
                    if(queue.has(ancestor)) {covered=true;break;}
                    if(!found&&kinds.has(ancestor)){local=kinds.get(ancestor);found=true;}
                    ancestor=ancestor.parentElement;
                }
                if(!covered) visit(el,uk,local);
            }
        } finally {
            queue.clear();
            observer.observe(root,{childList:true,subtree:true,characterData:true,attributes:true,attributeFilter:['title','placeholder','aria-label']});
        }
    }
    function add(el) {
        if(el?.nodeType!==1)return;
        queue.add(el);
        if(!frame)frame=requestAnimationFrame(flush);
    }
    const observer=new MutationObserver(records=>{
        if(api.language()!=='uk')return;
        for(const {type,target,addedNodes} of records) {
            if(type==='attributes')add(target);
            else if(type==='characterData')add(target.parentElement);
            else for(const n of addedNodes) add(n.nodeType===3?n.parentElement:n);
        }
    });
    // Plutonium creates menus as siblings of the application. Handle only menus
    // opened by this window and only while they are visible.
    const menuClick=event=>{
        if(!event.target.closest('button,.ve-ui-ctx__row,.ve-fltr__h'))return;
        if(!event.target.closest('.fantik-import-language')&&event.target.closest('.ve-fltr__h,.ve-ui-ctx__row,.ve-ui-ctx__btn,.ve-ui-modal__inner,button')){
            trigger={owner:app,until:performance.now()+1000};
            requestAnimationFrame(()=>{
                if(!root.isConnected)return;
                for(const menu of document.querySelectorAll('body > .ve-ui-ctx__wrp')) {
                    if(!menu.isConnected || !menu.offsetWidth) continue;
                    if(!menu.querySelector('.ve-ui-ctx__row'))continue;
                    visit(menu,api.language()==='uk',kind);
                    menu.addEventListener('click',menuClick,{capture:true,once:true,signal:controller.signal});
                }
            });
        }
    };
    const controller=new AbortController();
    root.addEventListener('click',menuClick,{capture:true,signal:controller.signal});
    const onTab=e=>{
        if(e.target.closest('.ve-ui-tab__btn-tab-head,button')) {
            const tab=c?._tabs?.find?.(t=>t.wrpTab&&!t.wrpTab.classList.contains('ve-hidden'));
            if(tab&&tab!==lastTab) {lastTab=tab;add(tab.wrpTab);}
        }
    };
    let lastTab;
    root.addEventListener('click',onTab);
    const close=()=>{
        observer.disconnect();
        cancelAnimationFrame(frame);
        controller.abort();
        if(trigger?.owner===app) trigger=null;
        root.removeEventListener('click',onTab);
        mounted.delete(app);
    };
    mounted.set(app,{root,close,refresh:()=>add(root),api,kind});
    add(root);
}
export function connect(app,api,kind=context(app)) {
    observe(app,api,kind);
}
export function refreshInterface(){for(const view of mounted.values())view.refresh();}
export function disconnect(app){mounted.get(app)?.close();}
let trigger;
export function popup(other) {
    requestAnimationFrame(()=>{
        if(!other.rendered||!other.element?.isConnected)return;
        for(const [owner,view] of mounted) {
            if(owner===other)continue;
            for(const box of boxList(owner)) {
                const inner=box._modalMeta?.eleModalInner;
                if(!inner||!other.element.contains(inner))continue;
                const kind=owner._comp?._compSpell?._pageFilterSpells?._filterBox===box?'spell':context(owner);
                for(const f of box._filters)filterTerms(f,kind);
                observe(other,view.api,kind,true);
                return;
            }
        }
        const parent=trigger&&mounted.get(trigger.owner);
        if(parent && trigger.until>performance.now() && other.element.matches('.ve-app') &&
            /^(Settings|Snapshot Decks|Snapshots|Manage Snapshots|Filter|Select |Choose |Customize |Import |Unsaved Changes|Save Changes|Additional |Enter |Confirm)/.test(other.element.innerText.trim())) {
            observe(other,parent.api,context(trigger.owner),true);
        }
    });
}
