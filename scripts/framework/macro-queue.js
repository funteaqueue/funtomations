import {cast, escapeHTML} from './macro-cast.js';
import {dice} from './macro-dice.js';
import {claimPicker, tokenAtClient} from './target-picker.js';

const labels = {int:'Інтелект', wis:'Мудрість', cha:'Харизма', str:'Сила', dex:'Спритність', con:'Статура'};
const svgNS = 'http://www.w3.org/2000/svg';

function draw(layer, origin, range, assignments) {
    if (!canvas.clientCoordinatesFromCanvas) return;
    const point = t => canvas.clientCoordinatesFromCanvas(t.center);
    const fragment = document.createDocumentFragment();
    function add(type, attrs, text) {
        const el = document.createElementNS(svgNS, type);
        for (const [key,value] of Object.entries(attrs)) el.setAttribute(key, value);
        if (text != null) el.textContent = text;
        fragment.append(el);
    }
    const start = origin && point(origin);
    const ink = '#96e4d9';
    const label = {fill:'#fff', stroke:'#122326', 'stroke-width':4, 'paint-order':'stroke', 'text-anchor':'middle', 'font-size':14};
    if (start && range && canvas.dimensions?.distance) {
        const px = range * canvas.dimensions.size / canvas.dimensions.distance;
        const edge = canvas.clientCoordinatesFromCanvas({x:origin.center.x+px,y:origin.center.y});
        const r = Math.hypot(start.x-edge.x,start.y-edge.y);
        const attrs = {cx:start.x,cy:start.y,r};
        add('circle', {...attrs,stroke:'#112026','stroke-width':5,fill:'none'});
        add('circle', {...attrs,stroke:ink,'stroke-width':2.5,fill:ink,'fill-opacity':0.07});
        add('text', {...label, x:start.x, y:Math.max(20,start.y-r+18)}, range+' '+(canvas.scene.grid.units ?? ''));
    }
    const groups = new Map();
    assignments.forEach(({target},i) => {
        if (!groups.has(target)) groups.set(target,[]);
        groups.get(target).push(i+1);
    });
    for (const [target, numbers] of groups) {
        const {x,y} = point(target);
        if (start) add('line',{x1:start.x,y1:start.y,x2:x,y2:y,stroke:ink,'stroke-width':2,'stroke-dasharray':'6 4'});
        add('text', {...label,x,y:y+4},numbers.join(' · '));
    }
    layer.replaceChildren(fragment);
}

/** Local ordered queue. Never write game.user.targets, even transiently. */
function queue(context, {count=1, allowRepeatedTargets=true, range, signal, damage, attackType, bonus, animate} = {}) {
    if (signal?.aborted) return Promise.resolve(null);
    const attacks = damage != null;
    const slots = cast.slots(context);
    const board = globalThis.canvas?.ready ? canvas.app?.view ?? canvas.app?.canvas ?? document.getElementById('board') : null;
    const scene = board && canvas.scene?.id;
    const root = document.createElement('section');
    const layer = document.createElementNS(svgNS,'svg');
    root.className = 'fantik-queue';
    layer.classList.add('fantik-queue-overlay');
    root.innerHTML = `
        <header><span data-drag></span><span data-counter></span>
            <button data-undo title="Назад (Backspace)" aria-label="Назад">↶</button>
            <button data-gear title="Налаштування" aria-label="Налаштування" aria-expanded="false">⚙</button>
            <button data-cancel title="Скасувати (Esc)" aria-label="Скасувати">×</button></header>
        <div data-settings hidden>
            <label>Джерело<select data-source>${context.abilities.map(key =>
                `<option value="${escapeHTML(key)}">${escapeHTML(labels[key] ?? key)}</option>`).join('')}</select></label>
            <label>Бонус атаки<input type="number" data-bonus placeholder="Авто"></label>
            <label>Шкода<input data-formula></label>
            <button role="switch" aria-checked="true" data-animate>Анімація</button>
        </div>
        <div data-resources>
            <select aria-label="Рівень касту" data-slot>${slots.map(s => `<option>${s.label}</option>`).join('')}</select>
            <button role="switch" aria-checked="false" data-pay>${context.item ? 'Списати ресурси' : 'Списати чарунку'}</button>
            <button role="switch" aria-checked="false" data-ignore>Ігнорувати відстань</button>
        </div>
        <div data-modes><button data-mode="dis">Завада</button><button data-mode="normal">Нормальна</button>
            <button data-mode="adv">Перевага</button></div>
        <span data-hint role="status"></span>
        <footer><button data-start>Почати</button><button data-none>Без цілі</button>
            <button data-card>Лише картка в чат</button></footer>`;
    const el = key => root.querySelector('[data-'+key+']');
    const on = key => el(key).getAttribute('aria-checked') === 'true';
    const toggle = (key, value) => el(key).setAttribute('aria-checked', String(value));
    const hint = text => { el('hint').textContent = text; el('hint').hidden = !text; };
    const settings = show => { el('settings').hidden = !show; el('gear').setAttribute('aria-expanded',String(show)); };
    el('drag').textContent = context.name;
    el('gear').hidden = el('modes').hidden = el('card').hidden = !attacks;
    el('source').parentElement.hidden = !context.abilities.length;
    el('animate').hidden = typeof animate !== 'function' || !scene || !context.token
        || context.privacy.blind || context.privacy.whisper.length > 0
        || globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    el('bonus').value = bonus ?? '';
    el('slot').hidden = !attacks || !context.baseLevel;
    el('pay').hidden = !attacks || !(context.baseLevel || context.activity);
    el('ignore').hidden = !(scene && range && context.token);
    el('resources').hidden = ['slot','pay','ignore'].every(key => el(key).hidden);
    const assignments = [];
    let slot, max, mode = 'normal', drag, frame, paymentPreference, manualMode = false;
    const info = () => dice.attackData(context, {ability:el('source').value || undefined, attackType, bonus:el('bonus').value});
    function refresh() {
        el('counter').textContent = `Цілі ${assignments.length} / ${max}`;
        el('undo').disabled = !assignments.length;
        el('start').hidden = !assignments.length;
        for (const button of root.querySelectorAll('[data-mode]')) button.setAttribute('aria-pressed',String(button.dataset.mode === mode));
        hint(!el('pay').hidden && el('pay').disabled ? 'Ресурс недоступний. Можна без списання.' : '');
    }
    function configure() {
        slot = slots[el('slot').selectedIndex];
        const args = {...context, level:slot.level};
        max = typeof count === 'function' ? count(args) : count;
        if (!Number.isSafeInteger(max) || max < 1) throw new RangeError('Кількість цілей має бути додатним цілим числом.');
        if (assignments.length > max) assignments.length = max;
        if (attacks) {
            el('formula').value = typeof damage === 'function' ? damage(args) : damage;
            el('pay').disabled = !cast.canConsume(context, slot.key);
            toggle('pay', !el('pay').disabled && (paymentPreference ?? true));
            const attack = info();
            if (!attack) settings(true);
            if (!manualMode) {
                const {advantage, disadvantage} = attack?.options ?? {};
                mode = advantage && !disadvantage ? 'adv' : disadvantage && !advantage ? 'dis' : 'normal';
            }
        }
        refresh();
    }
    function allowed(target) {
        if (!scene || !canvas.ready || canvas.scene?.id !== scene || !target?.actor || !target.isVisible
            || canvas.tokens.get(target.id) !== target) return false;
        if (!el('ignore').hidden && !on('ignore')) {
            try {
                if (canvas.grid.measurePath([context.token.center, target.center]).distance > range+1e-6) {
                    hint('Ціль за межами відстані.');
                    return false;
                }
            } catch { /* No measured distance. Leave adjudication to the GM. */ }
        }
        return true;
    }
    return new Promise((resolve, reject) => {
        const controller = new AbortController();
        const listen = (node,type,fn) => node?.addEventListener(type,fn,{capture:true, signal:controller.signal});
        let release, teardown, settled = false;
        function finish(value, error) {
            if (settled) return;
            settled = true;
            controller.abort();
            release?.();
            if (frame != null) cancelAnimationFrame(frame);
            board?.classList.remove('fantik-queue-aim');
            root.remove();
            layer.remove();
            if (teardown != null) Hooks.off('canvasTearDown',teardown);
            if (error) reject(error);
            else resolve(value);
        }
        function submit(action) {
            if (action !== 'start') { assignments.length = 0; refresh(); }
            if (action === 'start' && (!assignments.length || assignments.some(a => !allowed(a.target)))) {
                hint('Перевір цілі й відстань або обери «Без цілі».');
                return;
            }
            const cardOnly = action === 'card';
            const attack = attacks && !cardOnly ? info() : null;
            const formula = el('formula').value.trim();
            if (attacks && !cardOnly && (!attack || !formula || !Roll.validate(formula))) {
                settings(true);
                hint(!attack ? 'Вкажи бонус атаки.' : 'Перевір формулу шкоди.');
                return;
            }
            finish({assignments, count:max, mode, cardOnly, attack, formula, level:slot.level,
                animate:!el('animate').hidden && on('animate'),
                slotKey:slot.key, consume:attacks && on('pay')});
        }
        function undo() { assignments.pop(); refresh(); }
        function click(event) {
            if (event.target !== board || event.button !== 0) return;
            event.preventDefault();
            event.stopImmediatePropagation();
            const target = tokenAtClient(event);
            if (!allowed(target) || assignments.length >= max) return;
            if (!allowRepeatedTargets && assignments.some(a => a.target === target)) return hint('Ця ціль уже в черзі.');
            assignments.push({target, mode});
            refresh();
            if (assignments.length === max) submit('start');
        }
        let lastView;
        function redraw() {
            if (settled) return;
            if (!canvas.ready || canvas.scene?.id !== scene) return finish(null);
            try {
                // Rebuild the SVG only when the camera or the ordered set of token positions changes.
                const view = [canvas.stage?.worldTransform?.a,canvas.stage?.worldTransform?.tx,canvas.stage?.worldTransform?.ty,
                    context.token?.center?.x,context.token?.center?.y,
                    ...assignments.flatMap(({target}) => [target.id,target.center.x,target.center.y])].join('|');
                if (view !== lastView) draw(layer, context.token, range, assignments);
                lastView = view;
            }
            catch (error) { console.warn('Fantik | Оверлей цілей', error); return; }
            frame = requestAnimationFrame(redraw);
        }
        try {
            configure();
            release = claimPicker(() => finish(null));
            listen(signal,'abort',() => finish(null));
            teardown = Hooks.on('canvasTearDown', () => finish(null));
            listen(el('slot'),'change',() => { try { configure(); } catch (e) { finish(null,e); } });
            listen(el('cancel'),'click',() => finish(null));
            listen(el('undo'),'click',undo);
            listen(el('gear'),'click',() => settings(el('settings').hidden));
            listen(el('pay'),'click',() => {
                paymentPreference = !on('pay');
                toggle('pay',paymentPreference);
            });
            listen(el('ignore'),'click',() => toggle('ignore',!on('ignore')));
            listen(el('animate'),'click',() => toggle('animate',!on('animate')));
            for (const key of ['none','card','start']) listen(el(key),'click',() => submit(key));
            for (const button of root.querySelectorAll('[data-mode]')) listen(button,'click',() => {
                manualMode = true;
                mode = button.dataset.mode;
                refresh();
            });
            listen(window,'keydown',event => {
                if (event.key === 'Backspace' && !event.target.closest?.('input,textarea,select,[contenteditable]')) undo();
                else if (event.key === 'Escape') finish(null);
                else return;
                event.preventDefault();
                event.stopImmediatePropagation();
            });
            listen(el('drag'),'pointerdown',e => {
                const box = root.getBoundingClientRect();
                drag = {x:e.clientX-box.x,y:e.clientY-box.y};
            });
            listen(window,'pointermove',e => {
                if (!drag) return;
                const x = Math.max(0,Math.min(innerWidth-root.offsetWidth,e.clientX-drag.x));
                const y = Math.max(0,Math.min(innerHeight-root.offsetHeight,e.clientY-drag.y));
                Object.assign(root.style,{left:x+'px',top:y+'px',transform:'none',bottom:'auto'});
            });
            listen(window,'pointerup',() => { drag = null; });
            document.body.append(root);
            if (scene) {
                board.classList.add('fantik-queue-aim');
                document.body.append(layer);
                listen(window,'pointerdown',click);
                redraw();
            }
        } catch (error) { finish(null,error); }
    });
}

export const targeting = Object.freeze({version:1, queue});
