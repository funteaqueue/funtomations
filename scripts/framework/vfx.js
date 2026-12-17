import {MODULE_ID} from './constants.js';
import {registerSocketHandler, emitToOthers} from './sockets.js';

/**
 * Generic data-driven 60 FPS PixiJS VFX runner & peer-to-peer relay.
 *
 * Player macros pass a pure-JSON animation spec (inline image data URLs,
 * keyframed sprites, motion afterimages, and particle emitters). No macro code
 * is ever evaluated remotely and no effect-specific assets live in the module.
 */
const SOCKET_EVENT = 'vfx.play';
const MAX_PLAYED_IDS = 64;
const MAX_PAYLOAD_AGE_MS = 15000;
const MAX_DURATION_MS = 10000;
const MAX_TEXTURES = 16;
const MAX_TEXTURE_BYTES = 350000;
const MAX_SPEC_CHARS = 450000;
const MAX_KEYFRAMES = 256;
const MAX_VISIBILITY_TOKENS = 64;
const MAX_SPRITES = 40;
const MAX_EMITTERS = 20;
const MAX_LIVE_PARTICLES = 260;
const MAX_CACHED_TEXTURES = 48;

const SAFE_IMAGE_DATA_URL = /^data:image\/(?:png|webp|jpeg|svg\+xml)(?:;charset=[^;,]+)?(?:;base64)?,/i;

const playedIds = new Set();
const textureCache = new Map();

const EASINGS = {
    linear: t => t,
    easeInQuad: t => t * t,
    easeOutQuad: t => 1 - (1 - t) * (1 - t),
    easeInOutQuad: t => (t < .5 ? 2 * t * t : 1 - ((-2 * t + 2) ** 2) / 2),
    easeInCubic: t => t * t * t,
    easeOutCubic: t => 1 - (1 - t) ** 3,
    easeInExpo: t => (t <= 0 ? 0 : 2 ** (10 * t - 10)),
    easeOutExpo: t => (t >= 1 ? 1 : 1 - 2 ** (-10 * t)),
    easeOutBack: t => 1 + 2.70158 * (t - 1) ** 3 + 1.70158 * (t - 1) ** 2
};

const clamp01 = v => Math.max(0, Math.min(1, v));
const randRange = (range, fallback = 0) => {
    if (Array.isArray(range)) {
        const a = Number(range[0]);
        const b = Number(range[1] ?? a);
        if (!Number.isFinite(a) || !Number.isFinite(b)) return fallback;
        return a + Math.random() * (b - a);
    }
    const n = Number(range);
    return Number.isFinite(n) ? n : fallback;
};

function rememberPlayed(id) {
    if (!id) return true;
    if (playedIds.has(id)) return false;
    playedIds.add(id);
    if (playedIds.size > MAX_PLAYED_IDS) {
        const oldest = playedIds.values().next().value;
        playedIds.delete(oldest);
    }
    return true;
}

function isAllowedTextureSrc(src) {
    if (typeof src !== 'string' || !src) return false;
    if (SAFE_IMAGE_DATA_URL.test(src)) return true;
    // Allow relative Foundry asset paths without encoded traversal or URL delimiters.
    let assetPath;
    try { assetPath = decodeURIComponent(src); } catch { return false; }
    return !/[\\:?#\u0000-\u001f\u007f]/u.test(assetPath)
        && /\.(?:png|webp|jpg|jpeg|svg)$/i.test(assetPath)
        && assetPath.split('/').every(part => part.trim() && part !== '.' && part !== '..');
}

function loadTexture(src) {
    const PIXI = globalThis.PIXI;
    const cached = textureCache.get(src);
    if (cached && !cached.destroyed) {
        textureCache.delete(src);
        textureCache.set(src, cached);
        return Promise.resolve(cached);
    }
    return new Promise((resolve, reject) => {
        const ImageCtor = globalThis.Image;
        if (typeof ImageCtor !== 'function') {
            reject(new Error('Image constructor unavailable'));
            return;
        }
        const img = new ImageCtor();
        img.onload = () => {
            try {
                const texture = PIXI.Texture.from(img);
                textureCache.set(src, texture);
                if (textureCache.size > MAX_CACHED_TEXTURES) {
                    const oldest = textureCache.keys().next().value;
                    textureCache.delete(oldest);
                }
                resolve(texture);
            } catch (error) {
                reject(error);
            }
        };
        img.onerror = () => reject(new Error('Failed to decode VFX texture'));
        img.src = src;
    });
}

function validEntries(entries, maximum, validEntry) {
    return entries === undefined || (Array.isArray(entries) && entries.length <= maximum
        && entries.every(validEntry));
}

function validSprite(sprite) {
    const frames = sprite?.keyframes;
    return Array.isArray(frames) && frames.length > 0 && frames.length <= MAX_KEYFRAMES
        && frames.every((frame, i) => frame && Number.isFinite(frame.t)
            && (i === 0 || frames[i - 1].t <= frame.t));
}

function validateSpec(spec) {
    if (!spec || typeof spec !== 'object') return false;
    if (!Number.isFinite(spec.duration) || spec.duration <= 0) return false;
    if (!spec.textures || typeof spec.textures !== 'object') return false;

    const entries = Object.entries(spec.textures);
    if (!entries.length || entries.length > MAX_TEXTURES) return false;
    let totalBytes = 0;
    for (const [key, src] of entries) {
        if (typeof key !== 'string' || !key || !isAllowedTextureSrc(src)) return false;
        totalBytes += src.length;
        if (totalBytes > MAX_TEXTURE_BYTES) return false;
    }
    if (!validEntries(spec.sprites, MAX_SPRITES, validSprite)) return false;
    if (!validEntries(spec.emitters, MAX_EMITTERS, emitter => emitter && typeof emitter === 'object')) return false;
    if (!validEntries(spec.visibilityTokens, MAX_VISIBILITY_TOKENS, uuid => typeof uuid === 'string' && !!uuid)) return false;
    try { return JSON.stringify(spec).length <= MAX_SPEC_CHARS; } catch { return false; }
}

function sampleKeyframes(keyframes, elapsed) {
    if (!Array.isArray(keyframes) || !keyframes.length) return null;
    if (elapsed < keyframes[0].t || elapsed > keyframes[keyframes.length - 1].t) return null;

    let prev = keyframes[0];
    let next = keyframes[keyframes.length - 1];
    for (let i = 0; i < keyframes.length - 1; i++) {
        if (elapsed >= keyframes[i].t && elapsed <= keyframes[i + 1].t) {
            prev = keyframes[i];
            next = keyframes[i + 1];
            break;
        }
    }
    const span = next.t - prev.t;
    const rawT = span > 0 ? clamp01((elapsed - prev.t) / span) : 1;
    const ease = typeof next.ease === 'string' && Object.hasOwn(EASINGS, next.ease) ? EASINGS[next.ease] : EASINGS.linear;
    const e = ease(rawT);
    const lerp = (a, b, fallback) => {
        const va = Number.isFinite(a) ? a : fallback;
        const vb = Number.isFinite(b) ? b : va;
        return va + (vb - va) * e;
    };
    const scaleX = lerp(prev.scaleX ?? prev.scale, next.scaleX ?? next.scale, 1);
    const scaleY = lerp(prev.scaleY ?? prev.scale, next.scaleY ?? next.scale, scaleX);
    return {
        x: lerp(prev.x, next.x, 0),
        y: lerp(prev.y, next.y, 0),
        scaleX,
        scaleY,
        rotation: lerp(prev.rotation, next.rotation, 0),
        alpha: clamp01(lerp(prev.alpha, next.alpha, 1))
    };
}

function computeSpawnPoint(spawn, progress) {
    if (!spawn || typeof spawn !== 'object') return {x: 0, y: 0, side: 1};
    const side = Math.random() < .5 ? 1 : -1;
    if (spawn.type === 'line') {
        const maxT = spawn.trackProgress ? clamp01(progress) : 1;
        const frac = (spawn.minFraction ?? 0) + Math.random() * Math.max(.05, maxT - (spawn.minFraction ?? 0));
        const dx = (spawn.x2 ?? 0) - (spawn.x1 ?? 0);
        const dy = (spawn.y2 ?? 0) - (spawn.y1 ?? 0);
        const len = Math.hypot(dx, dy) || 1;
        const nx = -dy / len;
        const ny = dx / len;
        const jitter = side * randRange(spawn.spreadNormal, 0);
        return {
            x: (spawn.x1 ?? 0) + dx * frac + nx * jitter,
            y: (spawn.y1 ?? 0) + dy * frac + ny * jitter,
            side
        };
    }
    if (spawn.type === 'box') {
        return {
            x: (spawn.x ?? 0) + (Math.random() - .5) * (spawn.w ?? 0),
            y: (spawn.y ?? 0) + (Math.random() - .5) * (spawn.h ?? 0),
            side
        };
    }
    return {x: spawn.x ?? 0, y: spawn.y ?? 0, side};
}

function computeVelocity(velocity, side, index, total) {
    if (!velocity || typeof velocity !== 'object') return {vx: 0, vy: 0, angle: 0};
    if (velocity.type === 'radial') {
        const baseAngle = velocity.angle ?? 0;
        const spread = velocity.spread ?? Math.PI * 2;
        const step = total > 1 ? (index / (total - 1) - .5) : 0;
        const jitter = (Math.random() - .5) * (velocity.jitter ?? 0);
        const angle = velocity.even ? baseAngle + step * spread + jitter : baseAngle + (Math.random() - .5) * spread;
        const speed = randRange(velocity.speed, 0);
        return {
            vx: Math.cos(angle) * speed + (velocity.biasX ?? 0),
            vy: Math.sin(angle) * speed + (velocity.biasY ?? 0),
            angle
        };
    }
    if (velocity.type === 'basis') {
        const fx = velocity.fx ?? 1;
        const fy = velocity.fy ?? 0;
        const nx = -fy;
        const ny = fx;
        const s = velocity.useSpawnSide ? side : (Math.random() < .5 ? 1 : -1);
        const along = randRange(velocity.along, 0);
        const across = s * randRange(velocity.across, 0);
        const vx = fx * along + nx * across + (velocity.biasX ?? 0);
        const vy = fy * along + ny * across + (velocity.biasY ?? 0);
        return {vx, vy, angle: Math.atan2(vy, vx)};
    }
    const vx = randRange(velocity.vx, 0);
    const vy = randRange(velocity.vy, 0);
    return {vx, vy, angle: Math.atan2(vy, vx)};
}

function tokensVisibleOnScene(scene, uuids) {
    if (!Array.isArray(uuids) || !uuids.length) return true;
    const placeables = scene.tokens?.placeables ?? [];
    for (const uuid of uuids) {
        const tok = placeables.find(t => t.document?.uuid === uuid);
        if (!tok?.isVisible || tok.document?.hidden) return false;
    }
    return true;
}

async function playLocalSpec(spec) {
    const scene = globalThis.canvas;
    const PIXI = globalThis.PIXI;
    const ticker = scene?.app?.ticker;
    const sceneId = scene?.scene?.id;
    if (!scene?.ready || !PIXI || !ticker) return false;
    if (!validateSpec(spec)) return false;
    if (spec.sceneId && spec.sceneId !== sceneId) return false;
    if (Number.isFinite(spec.ts) && Math.abs(Date.now() - spec.ts) > MAX_PAYLOAD_AGE_MS) return false;
    if (!tokensVisibleOnScene(scene, spec.visibilityTokens)) return false;
    if (!rememberPlayed(spec.id)) return false;

    const loaded = new Map();
    try {
        await Promise.all(Object.entries(spec.textures).map(async ([key, src]) => {
            loaded.set(key, await loadTexture(src));
        }));
    } catch (error) {
        console.warn(`${MODULE_ID} | VFX texture load failed`, error);
        return false;
    }
    if (!scene.ready || scene.scene?.id !== sceneId || scene.app?.ticker !== ticker
        || !tokensVisibleOnScene(scene, spec.visibilityTokens)) return false;

    const ADD = PIXI.BLEND_MODES?.ADD ?? 1;
    const totalDuration = Math.min(MAX_DURATION_MS, Math.max(50, spec.duration));
    const groundContainer = new PIXI.Container();
    const fxContainer = new PIXI.Container();
    const aboveHost = scene.interface ?? scene.effects ?? scene.stage;
    let groundHost = aboveHost;
    if (typeof scene.primary?.addChild === 'function') {
        const sortLayers = globalThis.foundry?.canvas?.groups?.PrimaryCanvasGroup?.SORT_LAYERS
            ?? globalThis.PrimaryCanvasGroup?.SORT_LAYERS;
        groundContainer.elevation = Number.isFinite(spec.elevation) ? spec.elevation : 0;
        groundContainer.sortLayer = (sortLayers?.TOKENS ?? 700) - 50;
        groundContainer.sort = 0;
        groundContainer.zIndex = 0;
        groundHost = scene.primary;
    }
    const pickHost = layer => (layer === 'ground' ? groundContainer : fxContainer);
    const makeSprite = (texKey, parent, {anchor, tint = 0xffffff, blend = 'normal'} = {}) => {
        const texture = loaded.get(texKey);
        if (!texture) return null;
        const sp = new PIXI.Sprite(texture);
        const ax = Array.isArray(anchor) ? anchor[0] : .5;
        const ay = Array.isArray(anchor) ? anchor[1] : .5;
        sp.anchor.set(Number.isFinite(ax) ? ax : .5, Number.isFinite(ay) ? ay : .5);
        sp.tint = Number.isFinite(tint) ? tint : 0xffffff;
        if (blend === 'add') sp.blendMode = ADD;
        sp.alpha = 0;
        parent.addChild(sp);
        return sp;
    };

    // Instantiate keyframed sprites (and optional motion-blur afterimage trails).
    const spriteEntries = [];
    for (const def of spec.sprites ?? []) {
        const parent = pickHost(def.layer);
        const ghosts = [];
        if (def.afterimages?.count > 0) {
            const count = Math.min(6, Math.floor(def.afterimages.count));
            for (let i = 0; i < count; i++) {
                const ghost = makeSprite(def.texture, parent, {
                    anchor: def.anchor,
                    tint: def.afterimages.tint ?? def.tint,
                    blend: def.afterimages.blend ?? 'add'
                });
                if (ghost) ghosts.push(ghost);
            }
        }
        const sp = makeSprite(def.texture, parent, def);
        if (!sp) continue;
        spriteEntries.push({def, sprite: sp, ghosts});
    }

    // Prepare declarative particle emitters.
    const emitterStates = (spec.emitters ?? []).map(def => ({
        def,
        burstDone: false,
        accum: 0
    }));
    const particles = [];

    const spawnOne = (def, progress, index, total) => {
        if (particles.length >= MAX_LIVE_PARTICLES) return;
        const tints = Array.isArray(def.tints) && def.tints.length ? def.tints : [def.tint ?? 0xffffff];
        const tint = tints[Math.floor(Math.random() * tints.length)];
        const sp = makeSprite(def.texture, pickHost(def.layer), {
            anchor: def.anchor,
            tint,
            blend: def.blend ?? 'normal'
        });
        if (!sp) return;
        const origin = computeSpawnPoint(def.spawn, progress);
        const vel = computeVelocity(def.velocity, origin.side, index, total);
        const scaleStart = randRange(def.scaleStart, .2);
        const scaleEnd = randRange(def.scaleEnd, scaleStart);
        const rotation = def.rotation === 'velocity' ? vel.angle : randRange(def.rotation, 0);
        const spinMag = randRange(def.spin, 0);
        const spin = def.spinMirror ? origin.side * Math.abs(spinMag) : spinMag;
        const swirlMag = randRange(def.swirl, 0);
        const swirl = def.swirlMirror ? origin.side * Math.abs(swirlMag) : swirlMag;
        const life = Math.max(.05, randRange(def.life, .5));
        const maxAlpha = clamp01(randRange(def.alpha, 1));
        sp.position.set(origin.x, origin.y);
        sp.scale.set(scaleStart);
        sp.rotation = rotation;
        particles.push({
            sprite: sp,
            parent: pickHost(def.layer),
            vx: vel.vx,
            vy: vel.vy,
            gravityY: Number.isFinite(def.gravityY) ? def.gravityY : 0,
            drag: Math.max(0, Number.isFinite(def.drag) ? def.drag : 2),
            swirl,
            swirlX: def.swirlAxis?.[0] ?? 0,
            swirlY: def.swirlAxis?.[1] ?? 0,
            scaleStart,
            scaleEnd,
            spin,
            life,
            maxAlpha,
            age: 0
        });
    };

    const startTime = performance.now();
    let prevTime = startTime;
    let finished = false;
    let teardownHook = null;

    const cleanup = () => {
        if (finished) return;
        finished = true;
        ticker.remove(tick);
        if (teardownHook !== null && typeof globalThis.Hooks?.off === 'function') {
            globalThis.Hooks.off('canvasTearDown', teardownHook);
        }
        try { groundContainer.parent?.removeChild(groundContainer); groundContainer.destroy({children: true, texture: false, baseTexture: false}); } catch {}
        try { fxContainer.parent?.removeChild(fxContainer); fxContainer.destroy({children: true, texture: false, baseTexture: false}); } catch {}
    };
    if (typeof globalThis.Hooks?.once === 'function') {
        teardownHook = globalThis.Hooks.once('canvasTearDown', cleanup);
    }

    const advance = () => {
        const now = performance.now();
        const dt = Math.min(50, now - prevTime) / 1000;
        prevTime = now;
        const elapsed = now - startTime;
        if (elapsed >= totalDuration || !scene.ready || scene.scene?.id !== sceneId) {
            cleanup();
            return;
        }

        // 1. Update keyframed sprites & motion-blur afterimages.
        for (const {def, sprite, ghosts} of spriteEntries) {
            const pose = sampleKeyframes(def.keyframes, elapsed);
            if (pose) {
                sprite.position.set(pose.x, pose.y);
                sprite.scale.set(pose.scaleX, pose.scaleY);
                sprite.rotation = pose.rotation;
                sprite.alpha = pose.alpha;
            } else {
                sprite.alpha = 0;
            }

            if (ghosts.length) {
                const ai = def.afterimages;
                const active = elapsed >= (ai.start ?? 0) && elapsed <= (ai.end ?? totalDuration);
                const lagMs = Number.isFinite(ai.lagMs) ? ai.lagMs : 18;
                const baseAlpha = Number.isFinite(ai.maxAlpha) ? ai.maxAlpha : .45;
                const fadeOut = ai.fadeOut > 0 && elapsed > (ai.end - ai.fadeOut)
                    ? clamp01((ai.end - elapsed) / ai.fadeOut)
                    : 1;
                for (let i = 0; i < ghosts.length; i++) {
                    if (!active) {
                        ghosts[i].alpha = 0;
                        continue;
                    }
                    const gPose = sampleKeyframes(def.keyframes, elapsed - (i + 1) * lagMs);
                    if (gPose && gPose.alpha > 0) {
                        ghosts[i].position.set(gPose.x, gPose.y);
                        ghosts[i].scale.set(gPose.scaleX, gPose.scaleY);
                        ghosts[i].rotation = gPose.rotation;
                        ghosts[i].alpha = Math.max(0, baseAlpha - i * (baseAlpha / (ghosts.length + .5))) * fadeOut * gPose.alpha;
                    } else {
                        ghosts[i].alpha = 0;
                    }
                }
            }
        }

        // 2. Drive burst & continuous emitters.
        for (const st of emitterStates) {
            const def = st.def;
            const start = def.start ?? 0;
            const end = def.end ?? start;
            if (elapsed < start) continue;

            if (def.burst > 0 && !st.burstDone) {
                st.burstDone = true;
                const count = Math.min(48, Math.floor(def.burst));
                for (let i = 0; i < count; i++) spawnOne(def, 1, i, count);
            }
            if (def.rate > 0 && elapsed <= end) {
                const span = Math.max(1, end - start);
                const progress = clamp01((elapsed - start) / span);
                st.accum += dt * Math.min(200, def.rate);
                while (st.accum >= 1) {
                    st.accum -= 1;
                    spawnOne(def, progress, 0, 1);
                }
            }
        }

        // 3. Advance live particles.
        for (let i = particles.length - 1; i >= 0; i--) {
            const p = particles[i];
            p.age += dt;
            if (p.age >= p.life) {
                p.parent.removeChild(p.sprite);
                p.sprite.destroy({texture: false, baseTexture: false});
                particles.splice(i, 1);
                continue;
            }
            const t = p.age / p.life;
            const damp = Math.exp(-p.drag * dt);
            p.vx *= damp;
            p.vy = p.vy * damp + p.gravityY * dt;
            const swirlStep = p.swirl ? Math.sin(p.age * 11) * p.swirl * dt : 0;
            p.sprite.x += p.vx * dt + p.swirlX * swirlStep;
            p.sprite.y += p.vy * dt + p.swirlY * swirlStep;
            if (p.spin) p.sprite.rotation += p.spin * dt;
            p.sprite.scale.set(p.scaleStart + (p.scaleEnd - p.scaleStart) * EASINGS.easeOutCubic(t));
            p.sprite.alpha = p.maxAlpha * clamp01(t * 7) * (1 - clamp01((t - .28) / .72));
        }
    };

    const tick = () => {
        try { advance(); }
        catch (error) {
            cleanup();
            console.warn(MODULE_ID + ' | VFX playback failed', error);
        }
    };
    try {
        groundHost.addChild(groundContainer);
        aboveHost.addChild(fxContainer);
        ticker.add(tick);
    } catch (error) {
        cleanup();
        throw error;
    }
    return true;
}

/**
 * Play a declarative PixiJS VFX spec locally and broadcast it to all other
 * connected clients over Fantik Automations' peer-to-peer socket.
 * @param {object} spec
 * @param {{broadcast?: boolean}} [options]
 * @returns {Promise<boolean>}
 */
async function play(spec, {broadcast = true} = {}) {
    if (!validateSpec(spec)) return false;

    const normalized = {
        ...spec,
        id: spec.id || globalThis.foundry?.utils?.randomID?.() || `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
        ts: Number.isFinite(spec.ts) ? spec.ts : Date.now(),
        sceneId: spec.sceneId ?? globalThis.canvas?.scene?.id ?? null
    };

    if (broadcast !== false) {
        emitToOthers(SOCKET_EVENT, normalized);
    }
    return playLocalSpec(normalized);
}

export const vfx = {
    version: 1,
    play
};

/**
 * Wire the peer-to-peer VFX socket listener. Call once during `init`.
 */
export function initVfx() {
    registerSocketHandler(SOCKET_EVENT, playLocalSpec);
}
