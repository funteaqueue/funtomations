const {test} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const rootDir = path.resolve(__dirname, '..');
const vfxSrc = fs.readFileSync(path.join(rootDir, 'scripts/framework/vfx.js'), 'utf8');

function stripExports(source) {
    return source
        .replace(/^\s*import\s+[^;]+;\s*$/gm, '')
        .replace(/\bexport\s+function\s+/g, 'function ')
        .replace(/\bexport\s+const\s+/g, 'const ');
}

class MockPoint {
    constructor(x = 0, y = 0) { this.x = x; this.y = y; }
    set(x, y = x) {
        if (!Number.isFinite(x) || !Number.isFinite(y)) throw new Error(`Non-finite point (${x}, ${y})`);
        this.x = x; this.y = y;
    }
}

class MockDisplayObject {
    constructor() {
        this.children = []; this.parent = null;
        this.position = new MockPoint(); this.scale = new MockPoint(1, 1); this.anchor = new MockPoint();
        this.alpha = 1; this.rotation = 0; this.tint = 0xffffff; this.blendMode = 0; this.destroyed = false;
    }
    get x() { return this.position.x; } set x(v) { this.position.x = v; }
    get y() { return this.position.y; } set y(v) { this.position.y = v; }
    addChild(c) { c.parent = this; this.children.push(c); return c; }
    removeChild(c) { const i = this.children.indexOf(c); if (i >= 0) this.children.splice(i, 1); c.parent = null; return c; }
    destroy() { this.destroyed = true; this.children = []; }
}

class MockSprite extends MockDisplayObject {
    constructor(texture) { super(); this.texture = texture; }
}

class MockImage {
    set src(val) {
        this._src = val;
        queueMicrotask(() => {
            if (typeof this.onload === 'function') this.onload();
        });
    }
    get src() { return this._src; }
}

function createCluster() {
    const clients = [];
    const createClient = (name, sceneId, {targetHidden = false} = {}) => {
        let fakeNow = 2000;
        let idSeq = 1;
        const socketHandlers = new Map();
        const onceHooks = new Map();
        const tickerFns = new Set();
        const primary = new MockDisplayObject();
        const iface = new MockDisplayObject();
        let playStarts = 0;
        let imageDecodes = 0;

        const casterToken = {
            document: {uuid: 'Scene.s1.Token.thailon', hidden: false, elevation: 0},
            isVisible: true, center: {x: 500, y: 500}, w: 100, h: 100
        };
        const targetToken = {
            document: {uuid: 'Scene.s1.Token.enemy', hidden: targetHidden, elevation: 0},
            isVisible: !targetHidden, center: {x: 700, y: 500}, w: 100, h: 100
        };

        class CountingImage extends MockImage {
            constructor() { super(); imageDecodes++; }
        }

        const sandbox = {
            MODULE_ID: 'fantik-automations',
            console, Math, Number, Array, Object, Symbol, Date, Set, Map, Boolean, Promise, Error, RegExp, queueMicrotask,
            Image: CountingImage,
            performance: {now: () => fakeNow},
            PIXI: {
                Container: MockDisplayObject,
                Sprite: MockSprite,
                BLEND_MODES: {ADD: 1},
                Texture: {from: img => ({src: img.src, destroyed: false})}
            },
            PrimaryCanvasGroup: {SORT_LAYERS: {TOKENS: 700}},
            foundry: {utils: {randomID: () => `${name}_id_${idSeq++}`}},
            Hooks: {
                once: (event, fn) => {
                    const id = idSeq++;
                    onceHooks.set(id, {event, fn});
                    return id;
                },
                off: (_event, id) => onceHooks.delete(id)
            },
            registerSocketHandler: (event, fn) => socketHandlers.set(event, fn),
            emitToOthers: (event, ...args) => {
                for (const other of clients) {
                    if (other.name !== name) other.receiveSocket(event, ...args);
                }
            },
            canvas: {
                ready: true,
                scene: {id: sceneId},
                grid: {size: 100},
                primary,
                interface: iface,
                app: {
                    ticker: {
                        add: fn => { playStarts++; tickerFns.add(fn); },
                        remove: fn => tickerFns.delete(fn)
                    }
                },
                tokens: {placeables: [casterToken, targetToken]}
            }
        };
        sandbox.globalThis = sandbox;
        vm.createContext(sandbox);
        vm.runInContext(`${stripExports(vfxSrc)}\ninitVfx();\nglobalThis.vfx = vfx;`, sandbox);

        const client = {
            name, sandbox, primary, iface,
            getPlayStarts: () => playStarts,
            getImageDecodes: () => imageDecodes,
            receiveSocket: (event, ...args) => socketHandlers.get(event)?.(...args),
            runToEnd() {
                for (let f = 0; f < 120 && tickerFns.size > 0; f++) {
                    fakeNow = 2000 + f * 16.5;
                    for (const fn of [...tickerFns]) fn();
                }
                assert.equal(tickerFns.size, 0, `${name}: ticker should clean up`);
                assert.equal(primary.children.length, 0, `${name}: primary container should clean up`);
                assert.equal(iface.children.length, 0, `${name}: interface container should clean up`);
            }
        };
        clients.push(client);
        return client;
    };
    return {createClient};
}

const sampleSpec = () => ({
    duration: 900,
    elevation: 0,
    visibilityTokens: ['Scene.s1.Token.thailon', 'Scene.s1.Token.enemy'],
    textures: {
        spear: 'data:image/png;base64,iVBORw0KGgo=',
        flake: 'data:image/webp;base64,UklGRh4A'
    },
    sprites: [{
        texture: 'spear',
        layer: 'above',
        keyframes: [
            {t: 0, x: 500, y: 500, scale: .5, rotation: 0, alpha: 0},
            {t: 150, x: 650, y: 500, scale: .5, rotation: 0, alpha: 1, ease: 'easeInExpo'},
            {t: 400, x: 500, y: 500, scale: .5, rotation: .1, alpha: 0, ease: 'easeOutCubic'}
        ],
        afterimages: {count: 3, start: 50, end: 220, lagMs: 16, maxAlpha: .45, tint: 0x7fd8ff, blend: 'add'}
    }, {
        texture: 'flake',
        layer: 'ground',
        keyframes: [
            {t: 150, x: 700, y: 500, scale: .2, alpha: 1},
            {t: 850, x: 700, y: 500, scale: 1, alpha: 0, ease: 'easeOutCubic'}
        ]
    }],
    emitters: [{
        texture: 'flake',
        layer: 'above',
        blend: 'add',
        start: 50,
        end: 200,
        rate: 80,
        burst: 6,
        spawn: {type: 'line', x1: 520, y1: 500, x2: 650, y2: 500, spreadNormal: [2, 8], trackProgress: true},
        velocity: {type: 'basis', fx: 1, fy: 0, along: [20, 50], across: [40, 80], useSpawnSide: true},
        drag: 2.2,
        swirl: 30,
        swirlAxis: [0, 1],
        scaleStart: [.1, .2],
        scaleEnd: [.2, .3],
        spin: [-4, 4],
        life: [.2, .35]
    }]
});

test('Scorching Ray example runs a complete ten-ray volley with bundled VFX only', async () => {
    const {createClient} = createCluster();
    const {sandbox,runToEnd,getPlayStarts} = createClient('caster','s1');
    const {canvas,vfx} = sandbox;
    canvas.dimensions = {size:100};
    const [origin,target] = canvas.tokens.placeables;
    const sequence = async ({animate}) => {
        const assignments = Array.from({length:10},()=>({target}));
        assert.equal(await animate({origin,assignments,sceneId:'s1'}),true);
    };
    sandbox.game = {modules:new Map([['fantik-automations',{api:{attacks:{sequence},vfx}}]])};
    const macro = fs.readFileSync(path.join(rootDir,'macros/scorching-ray-api.js'),'utf8');
    await vm.runInContext('(async()=>{'+macro+'\n})()',sandbox);
    assert.equal(getPlayStarts(),1);
    runToEnd();
});

test('vfx.play broadcasts pure-JSON spec to peers on same scene, respects visibility & scene, caches textures, and cleans up', async () => {
    const {createClient} = createCluster();
    const attacker = createClient('attacker', 'scene-1');
    const peer = createClient('peer', 'scene-1');
    const otherScene = createClient('other', 'scene-2');
    const hiddenPeer = createClient('hidden', 'scene-1', {targetHidden: true});

    const ok = await attacker.sandbox.vfx.play(sampleSpec());
    // Let async peer image decode microtasks settle.
    await new Promise(r => setTimeout(r, 10));

    assert.equal(ok, true);
    assert.equal(attacker.getPlayStarts(), 1);
    assert.equal(peer.getPlayStarts(), 1);
    assert.equal(otherScene.getPlayStarts(), 0);
    assert.equal(hiddenPeer.getPlayStarts(), 0);
    assert.equal(attacker.getImageDecodes(), 2);

    attacker.runToEnd();
    peer.runToEnd();

    // Second cast with same data URLs should hit texture LRU cache (0 new decodes).
    const ok2 = await attacker.sandbox.vfx.play(sampleSpec());
    await new Promise(r => setTimeout(r, 10));
    assert.equal(ok2, true);
    assert.equal(attacker.getImageDecodes(), 2);
    attacker.runToEnd();
    peer.runToEnd();
});

test('vfx.play rejects unsafe texture URLs, deduplicates ids, and supports broadcast: false', async () => {
    const {createClient} = createCluster();
    const a = createClient('a', 'scene-1');
    const b = createClient('b', 'scene-1');

    const unsafe = sampleSpec();
    unsafe.textures.evil = 'javascript:alert(1)';
    assert.equal(await a.sandbox.vfx.play(unsafe), false);

    const traversal = sampleSpec();
    traversal.textures.bad = '../../secret.png';
    assert.equal(await a.sandbox.vfx.play(traversal), false);

    const remote = sampleSpec();
    remote.textures.bad = '//example.invalid/texture.png';
    assert.equal(await a.sandbox.vfx.play(remote), false);

    const encodedPath = sampleSpec();
    encodedPath.textures.bad = 'assets/%2e%2e/texture.png';
    assert.equal(await a.sandbox.vfx.play(encodedPath), false);

    const malformed = sampleSpec();
    malformed.sprites[0].keyframes[0] = null;
    assert.equal(await a.sandbox.vfx.play(malformed), false);

    const tooLarge = {...sampleSpec(), metadata: 'x'.repeat(450000)};
    assert.equal(await a.sandbox.vfx.play(tooLarge), false);

    const local = {...sampleSpec(), id: 'fixed_1'};
    assert.equal(await a.sandbox.vfx.play(local, {broadcast: false}), true);
    await new Promise(r => setTimeout(r, 10));
    assert.equal(a.getPlayStarts(), 1);
    assert.equal(b.getPlayStarts(), 0);

    // Same id does not replay.
    assert.equal(await a.sandbox.vfx.play(local, {broadcast: false}), false);
    assert.equal(a.getPlayStarts(), 1);
    a.runToEnd();
});


test('vfx rechecks the scene after an asynchronous texture load', async () => {
    const {createClient} = createCluster();
    const client = createClient('a', 'scene-1');
    const playback = client.sandbox.vfx.play(sampleSpec(), {broadcast: false});
    client.sandbox.canvas.scene.id = 'scene-2';

    assert.equal(await playback, false);
    assert.equal(client.getPlayStarts(), 0);
    assert.equal(client.primary.children.length, 0);
    assert.equal(client.iface.children.length, 0);
});


test('vfx removes its ticker and display containers after a rendering error', async () => {
    const {createClient} = createCluster();
    const client = createClient('a', 'scene-1');
    const warnings = [];
    client.sandbox.console = {warn: (...args) => warnings.push(args)};

    assert.equal(await client.sandbox.vfx.play(sampleSpec(), {broadcast: false}), true);
    const sprite = client.iface.children[0].children.at(-1);
    sprite.position.set = () => { throw new Error('Test rendering error'); };
    client.runToEnd();
    assert.equal(warnings.length, 1);
    assert.match(warnings[0][0], /VFX playback failed/);
});
