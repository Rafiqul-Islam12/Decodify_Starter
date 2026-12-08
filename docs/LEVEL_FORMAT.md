# Level format

A level is one JSON file in `src/levels/world1/`. It has two halves:

1. a rectangular ASCII **map**, one character per tile;
2. a list of **objects** (coins, enemies, NPCs, the goal, …) placed by tile
   coordinate.

The engine turns the map into merged collision bodies and hands each object to
the entity registry. Nothing about a specific level is hard-coded in the
loader.

Start by copying `src/levels/world1/_template.json`.

---

## A complete, minimal level

```json
{
  "id": "1-3",
  "world": 1,
  "name": "My Level",
  "theme": "heap",
  "playerStart": { "x": 2, "y": 10 },
  "legend": {
    "#": "solid",
    "=": "oneway",
    "^": "spike",
    "S": "spring"
  },
  "map": [
    "................................................",
    "................................................",
    "................................................",
    "................................................",
    "................................................",
    "....................=====.......................",
    "................................................",
    "................................................",
    "................................................",
    "................................................",
    "................................................",
    "#########.......########........################",
    "#########.......########........################"
  ],
  "objects": [
    { "type": "goal", "x": 40, "y": 10 },
    { "type": "coin", "x": 8, "y": 10 },
    { "type": "enemy.walker", "x": 20, "y": 10 }
  ],
  "hint": "Optional one-line tip shown when the level starts."
}
```

`playerStart` decides where you appear; the map itself does not mark the spawn.
Objects are placed in tile units and may sit on empty tiles.

---

## Top-level fields

| Field         | Type                           | Required | Notes                                                      |
| ------------- | ------------------------------ | -------- | ---------------------------------------------------------- |
| `id`          | string                         | yes      | Unique. Shown on level-select cards and saved as the key.  |
| `world`       | number                         | yes      | Groups levels in level select.                             |
| `name`        | string                         | yes      | Display name.                                              |
| `theme`       | `"boot" \| "heap" \| "network" \| "recycle" \| "kernel"` | no | Defaults to `"boot"`. Unknown themes fall back silently. |
| `tileSize`    | number                         | no       | Defaults to `32`. Change only if you know why.             |
| `playerStart` | `{ x, y }`                     | yes      | Tile coordinates. Must not be inside a solid tile.         |
| `legend`      | `{ "<char>": "<kind>" }`       | yes      | Maps map characters to tile kinds.                         |
| `map`         | string[]                       | yes      | Rows of equal length. Max 400×400.                         |
| `objects`     | object[]                       | no       | Everything that is not a tile.                             |
| `hint`        | string                         | no       | Toast shown for a few seconds on entry.                    |
| `hints`       | string[3]                      | no       | ECHO tips: nudge, clue, solution.                          |
| `par`         | number (seconds)               | no       | Target time for the S/A/B rank (default 60).               |
| `finale`      | string                         | no       | Headline on the result screen of this level.               |

Validation rules are enforced by `npm run validate`; see
[Validator](#validator) below.

---

## The map

- One character per tile, left to right, top to bottom.
- **Every row must be the same length.** This is the single most common mistake.
- Empty characters are `.`, a space, or `_`. They never need a legend entry.
- Any other character must appear in `legend`, or validation fails.
- The level's pixel size is `width × tileSize` by `height × tileSize`.

### Built-in tile kinds

| Kind     | Default char | Collision                                  | Drawn as          |
| -------- | ------------ | ------------------------------------------ | ----------------- |
| `solid`  | `#`          | Solid on all sides.                        | Grass-topped dirt |
| `oneway` | `=`          | Solid only from above. Jump up through it. | Thin platform     |
| `spike`  | `^`          | No collision; kills on overlap.            | Spikes            |
| `spring` | `S`          | No collision; launches the player upward.  | Bounce pad        |
| `corrupt` | `X` (suggested) | Solid for enemies and for a walking player; **passable while Glitch Dashing** (Shift). | Flickering red static |

The character is yours to choose. `legend` is what gives it meaning, so you can
use `X` for solid and `~` for spikes if that reads better to you.

```json
"legend": { "X": "solid", "~": "spike" }
```

A `corrupt` run builds its own static bodies (`LevelManager.corrupts`). `GameScene` collides the player with them only while `player.isPhasing()` is false, and a dash that ends inside corruption keeps phasing until the player is clear (up to 0.9 s), so a dash can never leave the player stuck. Enemies always collide with it.

`spike` and `spring` become real entities when the level is built, so they
already behave correctly without object entries.

### Authoring tips

- Use a monospace font in your editor so columns line up.
- Keep a full row of `#` at the bottom as a floor and a row of `#` at the left
  as a wall until the map feels right.
- Because all rows must match, build the map by copy/pasting a blank row and
  editing it, rather than typing rows from scratch.
- `npm run validate` gives the row number when a row is the wrong length.

---

## Objects

Each object has a `type` (a string looked up in the entity registry) and tile
coordinates `x`, `y`.

```json
{ "type": "coin", "x": 12, "y": 9 }
```

The loader converts the tile coordinate to the centre of that tile in pixels
before calling the factory. Beyond `type`, `x`, and `y`, every other field is
passed through untouched — that is how each type gets its own options.

### Built-in types

| Type              | Extra fields        | Behaviour                                            |
| ----------------- | ------------------- | ---------------------------------------------------- |
| `coin`            | —                   | Collectible worth 10 points. Bobs.                   |
| `goal`            | —                   | Level exit. **Every level needs exactly one.**       |
| `enemy.walker`    | —                   | Patrols, turns at walls and ledges. Stomp to defeat. |
| `npc.keeper`      | `name`, `lines[]`   | Friendly NPC. Bumps into them to read dialogue.      |
| `platform.moving` | `dx`, `dy`, `speed` | Glides back and forth. `dx`/`dy` are in tiles.       |
| `enemy.forkbomb`  | —                   | Stomp it and it forks into two small, faster copies; those die normally. |
| `checkpoint`      | —                   | Save terminal. Touch it; later deaths respawn here (level is not reset). Stands on the floor like `goal`. |

### Patch Terminals and hackable objects

A terminal rewrites one property of every object that shares its `target` id.
Stand next to it and press **E**. `options[0]` is the value the level starts
with; the others cost code tokens (coins), paid once.

| Type           | Fields                                                              |
| -------------- | ------------------------------------------------------------------- |
| `terminal`     | `target`, `prop`, `options[] {value, cost?, note?}`, `title?`, `code?` (`{value}` placeholder) |
| `block.toggle` | `id`, `w`, `h`, `solid`. `x,y` = top-left tile. Prop: `solid`        |
| `zone.gravity` | `id`, `w`, `h`, `gravity` (1 normal, 0.3 floaty, -1 flipped). Prop: `gravity`. Affects the player only |
| `platform.moving` | add `id` to make it hackable. Prop: `speed` (0 = stopped)          |
| `hazard.firewall` | Laser. `dir` `"v"`/`"h"`, `length` (tiles); `onMs`+`offMs` to blink (`offMs` 0 = always on), `offsetMs`; `sweep` (tiles) + `speed` to move; `id` for terminals. Prop: `enabled` |
| `hazard.leak`     | MemoryLeak goo across the whole level. `y` = starting surface row, `speed` px/s, `delayMs`; optional `triggerX` column that starts it; `id` for terminals. Prop: `speed` |
| `dev.comment`     | Wall comment that decodes when Patch is near. `text` |
| `fake.wall`       | Hidden passage. `x,y` top-left tile, `w`, `h` |
| `fx.darkness`     | Light circle around Patch. `radius` px, optional `from`/`to` tile columns, `id` for terminals. Prop: `radius` |
| `platform.ghost`  | Faint one-way platform, `w` tiles; `onMs`+`offMs` to blink |
| `cmd.fragment`    | `command` "noclip"/"secret", `part` index |
| `hud.fall`        | Passing column `x` drops the level name to tile `landX`,`landY` as a platform |

```json
{ "type": "terminal", "x": 11, "y": 14, "target": "bridge", "prop": "solid",
  "options": [{ "value": false }, { "value": true, "cost": 3 }] },
{ "type": "block.toggle", "id": "bridge", "x": 14, "y": 15, "w": 12, "h": 1 }
```

Place enough tokens before a required terminal. Restarting a level refunds
what was spent in it.

Example with options:

```json
{
  "type": "npc.keeper",
  "x": 5,
  "y": 13,
  "name": "Keeper",
  "lines": ["Welcome.", "The spring is your friend.", "Mind the spikes."]
}
```

```json
{ "type": "platform.moving", "x": 23, "y": 13, "dx": 5, "dy": 0, "speed": 90 }
```

### Where an object sits

Most objects are centred on their tile. Two useful exceptions:

- `goal` is anchored at its **bottom** and is 96 px tall, so place it in the
  empty tile above the floor. A goal at `y: 13` stands on a floor at row 14.
- `npc.keeper` stands centred, with its name label below its feet.

### Unknown types do not crash

If a level references a type that is not registered, the loader logs a warning
and skips it. That keeps a participant's typo from making the level
unplayable. The warning lists every registered type.

---

## Validator

```bash
npm run validate
```

It checks every JSON file under `src/levels/`, except files beginning with `_`
(templates). It reports:

**Errors**

- missing or invalid `id`, `name`, `world`
- `map` not a non-empty array of strings
- rows of different lengths
- characters not covered by `legend`
- unknown tile kinds
- `playerStart` outside the map or inside a solid or corrupt tile
- objects without `type`/`x`/`y`
- no `goal` object
- duplicate level ids across files

**Warnings**

- objects outside the map bounds
- more than one goal (only the first is used)

The same validator runs in the unit tests, so `npm test` protects it too.

---

## Adding a level

1. Copy `src/levels/world1/_template.json` to `src/levels/world1/1-3.json`.
2. Edit `id`, `name`, map, legend, and objects.
3. Open `src/levels/worlds.ts` and add two lines:

   ```ts
   import level13 from './world1/1-3.json';
   ```

   then add it to the world's `levels` array:

   ```ts
   levels: [level11 as LevelDef, level12 as LevelDef, level13 as LevelDef],
   ```

4. Run `npm run validate`, then `npm run dev`.

Level select, the next-level button, unlocking, and saved bests all update
automatically. You do not touch any scene.

> Why the `as LevelDef` casts? JSON imports are typed structurally and the
> `legend` values come in as `string`. The validator is the real guarantee that
> the data matches the type.

---

## Levels built at runtime

A level does not have to be a file. Anything that produces a valid `LevelDef`
can be registered while the game is running — a level editor, a seed, or a
model response.

```ts
import { registerLevel } from '@/levels/worlds';
import { validateLevel } from '@/utils/validateLevel';
import type { LevelDef } from '@/types';

const candidate: LevelDef = buildMyLevel();
if (validateLevel(candidate).errors.length === 0) {
  registerLevel(candidate);
  this.scene.start('Game', { levelId: candidate.id });
}
```

Runtime levels are found by `getLevel()`, so `GameScene`, the HUD, restart, and
completion all work unchanged. They do **not** appear in level select unless
you also add them to a world's `levels` array.

**Always validate generated data first.** `validateLevel` is the same check the
CLI runs; it catches ragged rows, unknown legend characters, spawns inside
walls, and a missing goal. The AI walkthrough in [AI.md](AI.md) uses this as the
type guard for a generated level.
