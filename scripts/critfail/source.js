import {MODULE_ID} from '../framework/constants.js';

export const BASE='https://critfail.art/plutonium/uk/';
export const epicUrl=BASE+'epic.json';
const owned='epicSourceManaged';
export function sourcePlan(urls, enabled, managed) {
    const exists=urls.some(url=>String(url).trim()===epicUrl);
    if (enabled && !exists) return {urls:[...urls,epicUrl],managed:true};
    if (!enabled && managed) return {urls:urls.filter(url=>url!==epicUrl),managed:false};
    return {urls,managed};
}

export function registerSource() {
    game.settings.register(MODULE_ID,owned,{scope:'world',config:false,type:Boolean,default:false});
}

let adding;
export async function ensureEpic() {
    const brew=globalThis.BrewUtil2;
    if (!brew?.pAddBrewFromUrl) throw Error('Plutonium ще не готовий.');
    if (brew.hasSourceJson('FantikEL')) return;
    adding??=brew.pAddBrewFromUrl(epicUrl).finally(()=>adding=null);
    await adding;
    if (!brew.hasSourceJson('FantikEL')) throw Error('Не вдалося додати EL-UA з critfail.art');
}

let queue=Promise.resolve();
export function syncSource() {
    if (!game.modules.get('plutonium')?.active) return;
    queue=queue.then(async()=>{
        const enabled=game.settings.get(MODULE_ID,'epicLevels');
        const managed=game.settings.get(MODULE_ID,owned);
        if (!enabled && !managed) return;
        // Plutonium publishes its API asynchronously during ready.
        let config;
        for(let i=0;i<120;i++) {
            config=(game.plutonium??globalThis.plutonium??game.modules.get('plutonium').api)?.config;
            if (config?.getValue && globalThis.BrewUtil2?.pAddBrewFromUrl) break;
            await new Promise(resolve=>setTimeout(resolve,250));
        }
        if (!config?.getValue) throw Error('Plutonium API недоступний.');
        if (enabled!==game.settings.get(MODULE_ID,'epicLevels')) return;
        if (game.user.isActiveGM) {
            const current=config.getValue('dataSources','localHomebrew')??[];
            if (!Array.isArray(current)) throw Error('Невідомий формат списку джерел Plutonium.');
            const next=sourcePlan(current,enabled,managed);
            if (current!==next.urls) {
                await config.setValue('dataSources','localHomebrew',next.urls);
                const saved=config.getValue('dataSources','localHomebrew')??[];
                if (saved.includes(epicUrl)!==enabled) throw Error('Plutonium не зберіг джерело EL-UA.');
            }
            if (managed!==next.managed) await game.settings.set(MODULE_ID,owned,next.managed);
        }
        if (enabled) await ensureEpic();
    }).catch(error=>{
        console.warn(MODULE_ID,'Epic Legacy',error);
        if(game.user.isGM) ui.notifications.warn('Epic Legacy · '+error.message);
    });
    return queue;
}
