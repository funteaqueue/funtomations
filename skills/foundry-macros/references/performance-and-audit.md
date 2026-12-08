# Performance, server hygiene, and mandatory subagent audit

Real-world Foundry VTT 14 / dnd5e 6.x worlds often run with **Midi-QOL**, **Dice So Nice**, **Sequencer**, **JB2A**, and 4–6 connected clients. A macro that works in isolation can still spike ping, bloat the world's LevelDB database, stall chat cards for 15–20 seconds, or drop FPS unless its payloads, writes, dice waits, and animations stay within tight budgets.

## Verified pitfalls from live sessions (do not repeat)

### 1. Never persist `getRollData()` in Actor/Item/User flags (Midi-QOL amplification)
- **What went wrong:** Storing `state.last = {info, damageConfigs}` directly via `actor.setFlag('world', ...)` saved the full `getRollData()` object attached to `info.data` and every `damageConfigs[i].data`.
- **Why Midi-QOL makes this catastrophic:** Midi-QOL wraps `Item.prototype.getRollData` (`itemGetRollData`) and `Actor.prototype.getRollData` (`actorGetRollData`), injecting `data.item.flags = this.flags ?? {}` plus `CONFIG.DND5E` lookup tables (`cfg.skills`, `cfg.armorClasses`, `cfg.actorSizes`). When a macro is bound to an item through Fantik Automations (`Use macros instead`), `item.flags['fantik-automations'].useMacroInstead.command` holds the **entire macro source code**. Saving `getRollData()` into `actor.setFlag` writes **multiple copies of the entire macro + actor roll data (600–900+ KB)** into the Actor document on every attack, triggering `prepareData()` and broadcasting that payload to every player → severe ping spikes.
- **Rule:** Persist only minimal primitives and formula strings (`parts`, primitive `options`, `ability`, `mode`, `critical`, `target` UUID, `turn`, counters) — **target < 2 KB** per flag write. Re-hydrate fresh `getRollData()` on replay (e.g., Feint/reroll). On load, detect and compact any legacy bloated flag automatically.

### 2. Keep `ChatMessage.content` and embedded artwork small (avoid server `cleanHTML` stalls)
- **What went wrong:** Embedding a `900×1080` JPEG (162 KB binary / 216 KB base64) inside `<svg>` and wrapping the whole SVG in `encodeURIComponent()` inflated a single `ChatMessage.content` to **~245 KB** — and **~470 KB** on actions that referenced the artwork twice. Every cast stalled Foundry's Node thread during server-side `cleanHTML` sanitization (spiking ping for everyone), bloated `messages` LevelDB, and broadcast `~1.2–2.3 MB` across a 5-player table.
- **Rules:**
  - Keep macros and their artwork **self-contained** (do not store per-macro images inside `fantik-automations` unless the user explicitly asks for external module assets).
  - Resize embedded raster art to actual Foundry chat column width (**250–270 px wide**, e.g. `260×312`) and compress as **WebP** (~8–15 KB binary / ~11–20 KB base64).
  - **Never put raster base64 inside an `<svg>` that is `encodeURIComponent`-encoded**, and **never embed the same image twice** in one card. If combining raster art with an animated vector overlay, layer them in HTML (`<div style="position:relative"><img><img src="data:image/svg+xml;base64,..."></div>`) so the raster `<img>` stays separate and the transparent SVG overlay contains only vectors.
  - Deduplicate repeated SVG shapes using `<defs>` + `<use>`, keep orbit/keyframe counts lean (avoid 12+ infinite 24-keyframe animations accumulating on every historical message in chat), and encode pure-ASCII SVGs with `data:image/svg+xml;base64,${btoa(svg)}` (~1.33× overhead instead of ~2.5× from `encodeURIComponent`).

### 3. Minimize network round-trips and duplicate `ChatMessage.create()` calls
- **What went wrong:** Waiting on `await actor.setFlag(...)` *before* `ChatMessage.create()`, then sending two sequential `ChatMessage.create()` calls (themed card + separate `nativeDamage` Apply card) on every attack added 3 sequential server round-trips and doubled chat traffic.
- **Rules:**
  - Run `saveState()` concurrently with `publish()` (`const saving = saveState(); await publish(row); await saving;`) when state is already updated in memory.
  - When `fantik-automations` `api.buildCardData` is active and targets are recorded, `<div data-fantik-damage>` already receives the live native `<damage-application>` tray — **do not** emit a second `nativeDamage` `ChatMessage` for targeted casts. Only emit the separate native Apply message when untargeted or when the module API is unavailable.

### 4. Foundry 14 `ChatMessage` in-place `rolls` mutation & `Roll.fromTerms` traps
- **What went wrong:** In Foundry 14, `new ChatMessage({rolls})` and `ChatMessage.create(data)` can mutate the passed `rolls` array **in place**, replacing `Roll` instances with serialized JSON strings. Passing the same `damages` array to both `buildCardData` and a fallback/retry `ChatMessage.create` broke subsequent calls with `toJSON is not a function`.
- **Rules:**
  - Always pass fresh shallow copies (`[...rolls]`) to `new ChatMessage(...)`, `buildCardData(...)`, fallback Apply cards, and rebuild clean data objects before each retry attempt.
  - When reconstructing display batches for Dice So Nice with `Roll.fromTerms(...)`, never mix unevaluated `OperatorTerm` instances with evaluated `Die` terms — group same-face dice into evaluated `Die` terms or valid evaluated terms only.

### 5. Dice So Nice latency and anti-deadlock timeouts
- **What went wrong:** Calling `await showForRoll(...)` followed by `await waitQueue()` (which waits through full `timeBeforeHide` fade-out) sequentially for attack, main damage, and extra damage delayed card appearance by **15–20 seconds**. Separately, `await wait` on `diceSoNiceRollComplete` without a timeout could hang permanently if a socket/event dropped, leaving the card missing and the re-entry `LOCK` stuck until F5.
- **Rules:**
  - For standard (non-interactive) throws, once attack + damage rolls are evaluated, launch DSN `showForRoll` batches concurrently (`Promise.allSettled`) without extra `waitQueue()` fade-out stalls between rolls.
  - Wrap every external/event wait (`showForRoll`, `diceSoNiceRollComplete`, `waitQueue`) in a bounded timeout (e.g., `10–15 s` for standard throws, `45 s` for interactive physical throws, `6 s` for queue drain) so a lost event falls back gracefully and always publishes the card and releases `LOCK`.

### 6. Client FPS and VFX resource hygiene
- **DOM overlays:** In `requestAnimationFrame` target-picker loops (`draw()`), round screen coordinates to integer pixels and skip DOM writes when unchanged (`if (html !== lastHtml) { svg.innerHTML = html; lastHtml = html; }`). Never rewrite `svg.innerHTML` 60 times/sec while idle.
- **High-volume VFX (Sequencer / JB2A):** Spawning 40–100+ simultaneous JB2A `<video>` effects saturates GPU video decoding, drops FPS, and aborts animations mid-flight. For barrages/volleys (10+ projectiles), prefer lightweight Sequencer vector `.shape()` + PIXI filters (natively broadcast to all players via Sequencer's `PLAY_EFFECT` socket) with sparse JB2A accents, paced in bounded waves synced to dice duration.

### 7. Midi-QOL launch path awareness
- `fantik-automations` wraps `Item.prototype.use` in `ready` (after Midi-QOL's `setup` patch), so clicking the item or macro slot goes straight to the macro and bypasses Midi-QOL's workflow.
- Clicking a specific Activity directly (`activity.use()`) executes `MidiActivityMixin.use()` checks (`preTargetingChecks`, `setupTargets`, `preChatChecks`) **before** `dnd5e.preUseActivity` fires. Once the macro is running, its direct `D20Roll`/`DamageRoll`/`ChatMessage.create` flow is not cancelled by Midi-QOL.

### 8. Never use Sequencer `.temporary()` on non-Crosshair public effects (freezes other clients' canvas!)
- **What went wrong:** Calling `.persist(true).temporary()` on a public Sequencer effect (e.g., `.atLocation({x:0,y:0}).temporary()` or `.attachTo(token).temporary()`) causes **every other client (`!effect.owner` — GM and other players)** to look up `this.data.source` inside `SequencerEffectManager.getPositionForUUID(this.data.source)` (`TemporaryPositionsContainer`). For plain `{x, y}` objects, JSON deserialization creates a new object reference so `Map.get()` is always `undefined`; for tokens, `PLAY_EFFECT` can arrive before `UPDATE_EFFECT_POSITION`. This throws an uncaught `TypeError: Cannot read properties of undefined (reading 'position')` inside `canvas.app.ticker` every frame — freezing canvas panning/rendering for all non-owner clients while the caster sees nothing wrong.
- **Rules:**
  - **Never** call `.temporary()` on ordinary Sequencer effects (`.atLocation({x,y})` or `.attachTo(token)`). It is strictly for Sequencer Crosshairs / client-only temporary source objects.
  - For temporary previews or hold loops that should not write to `Scene`/`Token` database flags and must self-clean on disconnect, use a bounded `.duration(120000)` + `.name(name)` (without `.persist()` or `.temporary()`) and stop early via `Sequencer.EffectManager.endEffects({name, sceneId})`.

---

## Resource budgets (PASS / WARN / FAIL thresholds)

| Metric | PASS (Target) | WARN | FAIL (Must fix before delivery) |
| --- | --- | --- | --- |
| Macro file size | ≤ 90 KB | 90–120 KB | > 120 KB |
| `ChatMessage.content` (worst-case action) | ≤ 40 KB | 40–60 KB | > 60 KB or duplicate base64 art |
| Embedded raster art (if any) | ≤ 270 px wide WebP, ≤ 18 KB base64, outside `<svg>` | 18–30 KB base64 | > 30 KB base64, JPEG/PNG > 300 px, or inside `encodeURIComponent(svg)` |
| `setFlag` / `actor.update` / `item.update` payload | ≤ 2 KB | 2–5 KB | > 5 KB or contains `getRollData()` / `item.flags` |
| `ChatMessage.create` per cast | 1 (targeted with Fantik) | 2 (justified untargeted/fallback) | ≥ 2 redundant messages per targeted cast |
| Blocking DB writes before card publish | 0–1 lightweight resource spend | 1 non-resource flag write | Blocking `setFlag` or multiple sequential DB writes before `publish()` |
| Dice wait latency (non-interactive) | Concurrent `showForRoll`, timeout-bounded | Sequential `showForRoll` without `waitQueue` | Sequential `showForRoll` + `waitQueue()` per roll, or untimed `await` |
| `requestAnimationFrame` / listeners / VFX | Diff-guarded DOM writes; full cleanup; bounded concurrent `<video>` (≤ 12) | Minor unguarded redraw | Unconditional `innerHTML` @ 60 fps, leaked hooks/locks, or 25+ concurrent `<video>` VFX |

---

## Mandatory subagent performance & resource audit

**Before delivering any newly created or substantially modified macro, launch a dedicated read-only audit subagent** (using `invoke_subagent` with `research` or a read-only auditor role) to inspect the finished macro file independently. Do not skip this step for non-trivial macros.

### Audit procedure
1. Finish writing and functionally testing the macro first.
2. Invoke a read-only subagent (`Role: "Macro Performance Auditor"`) with the exact absolute path of the finished macro file and the audit prompt below.
3. Wait for the subagent's scorecard.
4. **Gate:** Fix every **FAIL** (and any high-impact **WARN**), re-run functional checks, and confirm the final numbers before replying to the user. Report only actually measured sizes and counts.

### Subagent audit prompt template

```text
Audit the finished Foundry VTT 14 / dnd5e 6.x macro at <ABSOLUTE_MACRO_PATH> for server load, network/DB bloat, latency, client FPS, and Midi-QOL / Foundry 14 safety.

Read the file and measure/check every item below (run read-only node checks if available; do not edit any files):
1. File & media payload:
   - Exact macro file size in KB.
   - Any embedded base64/data URIs: format, dimensions, binary & base64 KB, whether raster images are placed inside `<svg>` or duplicated across actions (e.g. feint/ghost), and worst-case `ChatMessage.content` size in KB (and ×5 players broadcast estimate).
2. Database & flag writes (`setFlag`, `actor.update`, `item.update`, `user.setFlag`):
   - Inspect every written object: verify zero `getRollData()`, `item.flags`, or full Actor/Item/Roll graphs are persisted (Midi-QOL injects `item.flags` into `Item#getRollData`).
   - Estimate serialized byte size of each write and check whether any write blocks `ChatMessage.create()` unnecessarily.
3. ChatMessage & Foundry 14 safety:
   - Count `ChatMessage.create()` calls per targeted vs untargeted cast; flag redundant Apply messages when Fantik Automations `buildCardData` already provides native Apply.
   - Verify `rolls` arrays passed to `new ChatMessage`, `buildCardData`, `ChatMessage.create`, and retries are shallow-cloned (`[...rolls]`) to avoid Foundry 14 in-place mutation.
4. Dice So Nice latency & deadlocks:
   - Check for sequential `showForRoll` + `waitQueue()` chains across attack/damage/extra rolls.
   - Verify every external/event wait (`diceSoNiceRollComplete`, `showForRoll`, `waitQueue`) has a bounded timeout and cannot leave the re-entry lock stuck.
5. Client CPU / GPU / FPS:
   - Check `requestAnimationFrame` loops for unguarded `innerHTML` writes every frame.
   - Check infinite CSS `@keyframes` count per chat message and concurrent Sequencer/JB2A `<video>` spawns.
   - Check cleanup of DOM elements, window listeners, Foundry hooks, target markers, and lock ownership in `finally`.

Return a concise scorecard: PASS / WARN / FAIL for each of the 5 categories with exact measured numbers, file line references, and specific fixes for any WARN/FAIL.
```
