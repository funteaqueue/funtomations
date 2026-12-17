import {MODULE_ID} from '../framework/constants.js';

// Pre-0.8.14 imports keep their original document IDs and saved text. Change
// visible text nodes only, so links, inline rolls and editable fields survive.
export function legacyCircle(value) {
    return value.replace(/ · Щ([123])(?=$|\s)/g,' · Епічне коло $1')
        .replace(/Епічне закляття · щабель ([123])/g,'Епічне коло $1')
        .replace(/Епічні закляття · щабель ([123])/g,'Епічне коло $1')
        .replace(/Максимальний щабель епічн(?:их заклять|ого закляття)/g,'Найвище епічне коло')
        .replace(/([123])-й щабель/g,(_,n)=>['','1-ше','2-ге','3-тє'][n]+' епічне коло')
        .replace(/(один|кожен) щабель/g,(_,w)=>(w==='один'?'одне':'кожне')+' епічне коло')
        .replace(/епічне коло понад 1-й/g,'епічне коло понад 1-ше')
        .replace(/нижчого щабля, ніж найвищий доступний/g,'нижчого епічного кола, ніж найвище доступне')
        .replace(/щаблями/g,'епічними колами').replace(/щаблях/g,'епічних колах')
        .replace(/щаблів/g,'епічних кіл').replace(/щаблі/g,'епічному колі')
        .replace(/(?<!епічного )щабля/g,'епічного кола')
        .replace(/Щабель/g,'Епічне коло').replace(/щабель/g,'епічне коло')
        .replace(/епічн(?:е|ого|і|их) (закляття|заклять)(?= (?:Первісного )?[123]-го епічного кола)/g,'$1');
}
export function legacyNodes(root) {
    if(!root||!/[Щщ]аб| · Щ[123]/.test(root.textContent)) return;
    const walker=document.createTreeWalker(root,NodeFilter.SHOW_TEXT);
    while(walker.nextNode()) {
        const node=walker.currentNode;
        if(!/[Щщ]аб| · Щ[123]/.test(node.data)||node.parentElement?.closest('textarea,input,prose-mirror,[contenteditable=true]')) continue;
        const value=legacyCircle(node.data);
        if(value!==node.data) node.data=value;
    }
}
export function legacySheet(app) {
    const actor=app.actor??app.document;
    if(!actor?.items?.some?.(item=>item.flags?.[MODULE_ID]?.epic)) return;
    for(const row of app.element.querySelectorAll('[data-item-id]')) {
        const item=actor.items.get(row.dataset.itemId);
        if(item?.flags?.[MODULE_ID]?.epic) legacyNodes(row);
    }
}
