# Fantik Automations integration

This reference covers [Fantik’s Automations](https://github.com/funteaqueue/funtomations) 0.10.0 for Foundry 14 and dnd5e 6.x. Tests use mocks and browser DOM interactions. Verify the installed API before relying on a method.

## Public API and optional capabilities

`module.js` exposes the following after `ready`:

```js
const mod = game.modules.get('fantik-automations');
const api = mod?.active ? mod.api : undefined;
// api includes cast, targeting, dice, attacks, spellCards, registry, sockets, utils and vfx
```

- `api.spellCards.version === 6` exports `checkHits`, `buildCardData`, `createCard`, `rollRecordedSave`, `applyRecordedAttack` and `getWounded`.
- `getWounded({targetUuid, actorUuid, sceneId, signal})` returns a Promise of a boolean, never exact HP. The caster may be the assigned character or another actor owned by the requester, including a selected token's synthetic actor. No GM, timeout, or rejected target needs manual healthy/damaged selection, not a blocked cast.
- `api.utils.applyEffectToActor(actor, effectData)` handles module-flagged effects locally or via GM; returns `'applied'`, `'relayed'`, or `false`. Relayed does not mean confirmed applied. Same-named module markers may be replaced. `api.utils.deleteDocument(doc)` handles module-flagged documents and returns `'deleted'`, `'relayed'`, or `false`. These are effect/document helpers, not generic damage application.
- `api.registry`, `api.AutomationManager`, and `api.sockets.{registerSocketHandler, emitToOthers}` are framework extension facilities. Do not register ad-hoc socket commands in a player macro as a substitute for installed GM-side support. Read `framework/registry.js` and `framework/sockets.js` before extending the framework.

`framework/item-macros.js` implements **Manage Macros / Use macros instead** for items/features/spells. It supplies macro context including `actor`, `token`, `speaker`, `item`, `itemActor`, `activity`, and `event`. Treat that as optional binding context; resolve the actual caster using the current skill priority, and never consume another actor's item resources. Standalone macros must not require this context.

## Shared macro API 1

### Independent attacks

Use [Scorching Ray](../assets/scorching-ray-api.js) when all attacks can be committed together. After checking for `api?.attacks?.sequence`, the core call is

```js
const result = await api.attacks.sequence({
  name: 'Scorching Ray', baseLevel: 2, count: ({level}) => level + 1,
  damage: '2d6', damageType: 'fire', allowRepeatedTargets: true,
  buttons: ['damage'], diceStyle: {damage: {color: '#ff9f65', icon: 'dice-d6', dsn: 'fire'}}
});
if (!result) return;
```

- Pass the actual `item` and `activity` when bound. The sequence owns caster selection, picker, slot or activity consumption, animation and publication. Use one entry point per cast, including when Midi-QOL is active.
- Standard dice appear together within the Dice So Nice cap. Interactive throws finalize the attack phase before damage. For A → B → A, `result.messages` contains two cards. A owns attacks 1 and 3. B owns attack 2. `message` is the first card. Inspect `complete` before processing an interrupted series. Check chat and resources after a failure. Repeating the call starts another cast.
- GM-only selections start from current AC, criticals and natural 1. The GM can change ✓ or × and decide unknown results. Only an explicit action changes HP. `buttons` defaults to `['damage']`. Use `['healing']`, both actions, or `[]` for read-only results. Untargeted cards have no application controls.
- `diceStyle.attack` and `diceStyle.damage` accept a chat color, icon name or `false`, and a `dsn` colorset or appearance object. `renderCard({header,body})` runs per target. Keep the supplied body or one `data-fantik-entry` element per row ID. Escape custom names and use the card's local roll indices. `animate({origin,assignments,sceneId})` runs once per volley. Keep the effect optional and separate from dice and resource writes.

### Conditional chains and custom rolls

For [Chromatic Orb](../assets/chromatic-orb-api.js), a later attack depends on a decision after the previous roll. Resolve `const ctx = await api.cast.resolve({name,baseLevel})` once. Stop on cancellation. Use `cast.canConsume(ctx,key)` and, if selected, `await cast.consume(ctx,key)` once for a standalone slot. Handle `spent`, `none`, `uncertain` and `cancelled`. The Orb example keeps its native activity path to preserve configured action costs. Never charge through both paths.

- `await api.targeting.queue(ctx,{count:3,allowRepeatedTargets:false})` works for a fixed origin. A null result cancels. An empty assignment list can mean an untargeted cast or a card-only choice. Check `cardOnly`. For moving origins, validate each step against the previous live token before rolling it.
- Use `dice.attackData`, `dice.attack` and `dice.damage` for individual rolls. Keep the results returned by `await api.dice.resolve(roll,ctx)` or `await api.dice.resolveBatch(rolls,ctx)`. For interactive throws, wait for the final retained d20 before building critical damage. In the Orb example, two ordinary displays start concurrently, while custom interactive handling preserves timeout, deletion and scene cleanup.
- After explicit 3D playback, use `spellCards.buildCardData` with `flags['dice-so-nice'] = {skip:true}` on the resulting message. Calling `createCard` here would play dice again. Keep evaluated rolls and refresh the array on each publication attempt. Update one history card only when the design calls for it.
- For a separate GM-assisted hit query, `spellCards.checkHits({attacks,actorUuid,sceneId,signal})` accepts up to 32 entries with `targetUuid`, `total`, `natural` and `critical`. Results are booleans or `null` in input order. Leave unknown outcomes to manual adjudication. Ordinary sequence cards already provide GM selection.

See [MACRO-API.md](https://github.com/funteaqueue/funtomations/blob/main/MACRO-API.md) for the complete options and [the five-spell audit](https://github.com/funteaqueue/funtomations/blob/main/MACRO-API-AUDIT.md) for tested boundaries.

## Generic cards: API 4+ / card metadata version 2

Use `api.spellCards.createCard({content, caster, casterToken, targets, save, damageRolls, rollMode, showRolls})` for any spell, item, or feature:

- `caster` is the actor resolved by the selected-token-first rule; optional `casterToken` supplies its exact scene instance. No Item lookup, slot check, resource consumption, or automatic HP change occurs.
- `targets`: Token objects, TokenDocuments, or `{actor, token, name, img}` UUID descriptors. Duplicates are removed. Omit/empty for untargeted use, which has no target-bound controls.
- `save`: optional `{ability, dc, onSave}`; ability is one of `str/dex/con/int/wis/cha`, DC is the caster's resolved DC, onSave is `none/half/full`. Invalid save metadata omits the control, not the card.
- `damageRolls`: already evaluated, typed `CONFIG.Dice.DamageRoll` objects. The helper does not evaluate/reroll them. Omit for a save-only/chat-only card. Rolls become a native dnd5e 6 `damage` message with `system.targets` and appropriate `system.onSave`.
- `content`: themed HTML, wrapped in `.fantik-spell-card`. Foundry sanitizes it on message creation. No flavor prose is added. By default all damage dice and totals are appended; `showRolls:false` is appropriate only if custom content already displays every actual damage die.
- `rollMode` defaults to the current core setting. The helper applies privacy, awaits Dice So Nice when present, and suppresses duplicate playback on publication. Do not separately animate these rolls before calling it.

`buildCardData(options)` returns the same data without publication or animations. When using it, the macro owns DSN timing/skip flags and must preserve all dice/privacy. If the module is absent, keep a plain/native card path; no macro should reject a cast because API 4 is missing.

For the current compact design, use `showRolls:false` when the themed card supplies inspectable totals with complete hover tooltips; do not append duplicate raw-dice rows. See [ui-design.md](ui-design.md). For one updating sequential card, the native tray must receive only the current step's damage rolls and current recorded targets. Preserve older attacks/damage in the serialized history and roll anchors rather than passing every prior DamageRoll to the tray, which would sum them. The user chose this existing API 4/native Apply approach over custom damage/healing buttons; a UI-only task does not imply a module upgrade.

Optional `[data-fantik-save]` and `[data-fantik-damage]` slots place controls inside the custom layout; otherwise controls append to the card. The GM gets one save button per recorded target and the original native `damage-application` element for damage messages. Players get the themed content/rolls only. No damage element is fabricated if the system did not render one.

`rollRecordedSave(message, {targetUuid, event, button})` uses the recorded ability/DC and exact token actor. It requires a GM viewing the message, rejects UUIDs not recorded in the card, and locks duplicate clicks until the native save completes or is cancelled. Omitting targetUuid works only for one target. Never use the GM's current controlled token as the save target.

**Save outcomes do not automatically set damage multipliers for standalone cards.** onSave records the rule, but there is no native activity outcome workflow to reconcile it. The GM selects the appropriate 0/half/full multiplier and explicitly applies damage. Native damage application handles damage traits. Do not claim automatic save-to-damage adjudication.

## Stored contract and legacy compatibility

Generic flags: `flags['fantik-automations'].spellCard = {version:2, targets, save, damage}`. Save-only cards retain targets in these flags; native damage cards use `system.targets`. The renderer is registered on `dnd5e.renderChatMessage`; it uses `.fantik-spell-card` and optional control slots, not a spell name or kind.

Old Toll the Dead `{kind:'toll-the-dead',version:1}` cards with `.fantik-toll-card` and `flags.world.fantikTollTheDead` are adapted to the common renderer/handler as Wisdom saves. This compatibility adapter is the only reason to use that old metadata. New spells use version 2.

Installed world macros are not automatically rewritten by a module update.

For changed integrations, verify player-created cards on a GM client, exact target identity, privacy, no automatic HP writes, and no loss of casting when the helper module or GM is unavailable.

## Other module capabilities

- The module also exports `spellCards.applyRecordedAttack(message, {entryId, kind, multiplier})`. This is a GM-only action for an existing version-3 attack-chain entry, not a general-purpose damage function. `kind` is `damage` or `healing`; multiplier is 0.5, 1 or 2. It requires the recorded evaluated DamageRoll and exact target. A persistent receipt prevents reapplying an entry, including uncertain writes. Inspect `framework/spell-cards.js` and `tests/attack-chain.test.cjs` before creating version-3 metadata; `createCard` still builds version 2, not an attack chain.
- Version-3 cards can show current-AC hit hints only to the GM. Players do not receive hidden AC/HP. These hints are not final adjudication and do not automatically apply damage. The GM can override the initial selection before applying damage.
- **Use macros instead / Manage Macros** binds a macro to an item. **Public automation** publishes a copy of the macro for the world's catalogue; editing the original is not a live update to published copies. Exact names match; when available, `1d20-ua-plutonium` supplies EN/UK name equivalence. Do not register built-in automations to publish a player macro.
- `api.alternativeTokens.open(actor, tokenDocument)` opens the actor's image library. The optional token identifies the scene instance. Applying changes only that token's `texture.src`, not the portrait or prototype. The prototype image is the first gallery entry. Optional Quick Upload integration adds library images.
- Shared party maps provide a persistent M hotkey, team selection and uploads up to 10 MiB. They are a player-facing module feature, not a spell-targeting API. See `PARTY-MAPS.md` in the repository for storage and permissions.

Check the exact method rather than rejecting all future API versions:

```js
const mod = game.modules.get('fantik-automations');
const cards = mod?.active ? mod.api?.spellCards : undefined;
if (typeof cards?.createCard === 'function') {
  // Pass evaluated rolls and recorded targets as documented above.
} else {
  // Preserve the standalone/native chat-card path.
}
```
