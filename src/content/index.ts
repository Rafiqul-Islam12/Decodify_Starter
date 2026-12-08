import { registerEntity } from '@/core/Registry';
import { Checkpoint } from '@/entities/Checkpoint';
import { CmdFragment } from '@/entities/CmdFragment';
import { Coin } from '@/entities/Coin';
import { Darkness } from '@/entities/Darkness';
import { DevComment } from '@/entities/DevComment';
import { GhostPlatform } from '@/entities/GhostPlatform';
import { FakeWall } from '@/entities/FakeWall';
import { HudFall } from '@/entities/HudFall';
import { Firewall } from '@/entities/Firewall';
import { MemoryLeak } from '@/entities/MemoryLeak';
import { GravityZone } from '@/entities/GravityZone';
import { Terminal } from '@/entities/Terminal';
import { ToggleBlock } from '@/entities/ToggleBlock';
import { parseTerminalConfig } from '@/systems/terminalLogic';
import { Goal } from '@/entities/Goal';
import { MovingPlatform } from '@/entities/MovingPlatform';
import { Npc } from '@/entities/Npc';
import { Walker } from '@/entities/enemies/Walker';
import { ForkBomb } from '@/entities/enemies/ForkBomb';

/**
 * ┌──────────────────────────────────────────────────────────────────┐
 * │  YOUR GAME LIVES HERE                                            │
 * └──────────────────────────────────────────────────────────────────┘
 *
 * Every object in a level JSON is created by a factory registered below.
 * `"type": "coin"` in JSON -> the coin factory -> `new Coin(...)`.
 *
 * The built-ins are registered first. Add your own in the PARTICIPANT ZONE.
 *
 * The factory receives pixel coordinates (the level loader has already
 * converted the tile position for you).
 */

/* ------------------------------------------------------------ built-ins */

registerEntity('coin', (scene, spec) => new Coin(scene, spec.x, spec.y));

registerEntity('enemy.walker', (scene, spec) => new Walker(scene, spec.x, spec.y));

registerEntity('goal', (scene, spec) => new Goal(scene, spec.x, spec.y));

registerEntity('platform.moving', (scene, spec) => {
  const platform = new MovingPlatform(scene, spec.x, spec.y, {
    dx: Number(spec.dx ?? 0),
    dy: Number(spec.dy ?? 0),
    speed: Number(spec.speed ?? 80),
  });
  // An `id` makes it hackable: a terminal can rewrite its `speed`.
  if (typeof spec.id === 'string') scene.hack.addTarget(spec.id, platform);
  return platform;
});

registerEntity('npc.keeper', (scene, spec) => {
  return new Npc(scene, spec.x, spec.y, {
    name: String(spec.name ?? 'Keeper'),
    lines: Array.isArray(spec.lines) ? spec.lines.map(String) : [],
    // Optional: `"texture": "npc-smith"` in level JSON after preloading
    // `assets/npc-smith.png`. See docs/CHARACTERS.md.
    texture: typeof spec.texture === 'string' ? spec.texture : undefined,
  });
});

/* ------------------------------------------------- PARTICIPANT ZONE ___ */

/* --- Decodify: The Corrupted Kernel ------------------------------------- */

/** Save terminal: death respawns here instead of restarting the level. */
registerEntity('checkpoint', (scene, spec) => new Checkpoint(scene, spec.x, spec.y));

/** Splits into two small copies when stomped. */
registerEntity('enemy.forkbomb', (scene, spec) => new ForkBomb(scene, spec.x, spec.y));

/** Laser: fixed, blinking (`onMs`/`offMs`) or sweeping. Hackable `enabled`. */
registerEntity('hazard.firewall', (scene, spec) => {
  const firewall = new Firewall(scene, spec.x, spec.y, {
    dir: spec.dir === 'h' ? 'h' : 'v',
    length: Number(spec.length ?? 4),
    onMs: Number(spec.onMs ?? 1200),
    offMs: Number(spec.offMs ?? 0),
    offsetMs: Number(spec.offsetMs ?? 0),
    sweep: Number(spec.sweep ?? 0),
    speed: Number(spec.speed ?? 80),
  });
  if (typeof spec.id === 'string') scene.hack.addTarget(spec.id, firewall);
  return firewall.beam;
});

/** Rising goo for vertical levels. `speed` px/s (hackable), `delayMs` head start. */
registerEntity('hazard.leak', (scene, spec) => {
  const leak = new MemoryLeak(
    scene,
    spec.y,
    Number(spec.speed ?? 24),
    Number(spec.delayMs ?? 2500),
    Number(spec.triggerX ?? 0) * scene.level.tileSize,
  );
  if (typeof spec.id === 'string') scene.hack.addTarget(spec.id, leak);
  return leak.pool;
});

/** Patch Terminal: rewrites a property of every object sharing its `target` id. */
registerEntity('terminal', (scene, spec) => {
  const config = parseTerminalConfig(spec);
  if (!config) {
    console.warn('[terminal] needs `target`, `prop` and at least two `options`; skipped.');
    return scene.add.zone(spec.x, spec.y, 1, 1);
  }
  return new Terminal(scene, spec.x, spec.y, config);
});

/** Hackable rectangle of blocks (`solid`). x,y = top-left tile; w,h in tiles. */
registerEntity('block.toggle', (scene, spec) => {
  const block = new ToggleBlock(
    scene,
    spec.x,
    spec.y,
    Number(spec.w ?? 1),
    Number(spec.h ?? 1),
    spec.solid === true,
  );
  if (typeof spec.id === 'string') scene.hack.addTarget(spec.id, block);
  return block;
});

/** Gravity region (`gravity` multiplier). x,y = top-left tile; w,h in tiles. */
registerEntity('zone.gravity', (scene, spec) => {
  const zone = new GravityZone(
    scene,
    spec.x,
    spec.y,
    Number(spec.w ?? 4),
    Number(spec.h ?? 4),
    Number(spec.gravity ?? 1),
  );
  if (typeof spec.id === 'string') scene.hack.addTarget(spec.id, zone);
  return zone.anchor;
});

// TODO(workshop): register your NPC here (challenge 1).
// TODO(workshop): register your enemy here (challenge 2).
// TODO(workshop): register your collectible here (challenge 6).
//
// One line each. The walkthroughs are in docs/CHALLENGES.md.
//
// Pattern:
//   import { MyThing } from '@/entities/MyThing';
//   registerEntity('my.thing', (scene, spec) => new MyThing(scene, spec.x, spec.y));

/**
 * A second NPC type. Copy this pattern for your own characters.
 *
 *   import { Npc } from '@/entities/Npc';
 *
 *   registerEntity('npc.smith', (scene, spec) =>
 *     new Npc(scene, spec.x, spec.y, {
 *       name: 'Smith',
 *       lines: ['I fix things.', 'Mostly things I broke.'],
 *     }),
 *   );
 *
 * Then in any level JSON:
 *
 *   { "type": "npc.smith", "x": 12, "y": 13 }
 */

/**
 * Your first enemy. Copy `Walker` (src/entities/enemies/Walker.ts) to a new
 * file, change how it moves, then register it here.
 *
 *   import { MySlime } from '@/entities/enemies/MySlime';
 *   registerEntity('enemy.slime', (scene, spec) => new MySlime(scene, spec.x, spec.y));
 */

// Nothing else needed: importing this file runs the registrations.

/** Wall comment that decodes when Patch is near. `text` may contain `\n`. */
registerEntity(
  'dev.comment',
  (scene, spec) => new DevComment(scene, spec.x, spec.y, String(spec.text ?? 'TODO')),
);

/** Hidden passage: looks solid, is not. `x, y` top-left tile, `w, h` in tiles. */
registerEntity(
  'fake.wall',
  (scene, spec) =>
    new FakeWall(scene, spec.x, spec.y, Number(spec.w ?? 2), Number(spec.h ?? 3)),
);

/** One piece of a hidden command. `command`: "noclip" | "secret", `part` index. */
registerEntity(
  'cmd.fragment',
  (scene, spec) =>
    new CmdFragment(
      scene,
      spec.x,
      spec.y,
      spec.command === 'secret' ? 'secret' : 'noclip',
      Number(spec.part ?? 0),
    ),
);

/** Passing column `x` drops the HUD level name onto tile (`landX`, `landY`). */
registerEntity('hud.fall', (scene, spec) => {
  const size = scene.level.tileSize;
  return new HudFall(
    scene,
    spec.x,
    (Number(spec.landX) + 0.5) * size,
    Number(spec.landY) * size,
  );
});

/** Dark except around Patch. `radius` px (hackable); `from`/`to` tile columns. */
registerEntity('fx.darkness', (scene, spec) => {
  const size = scene.level.tileSize;
  const darkness = new Darkness(
    scene,
    Number(spec.radius ?? 170),
    spec.from === undefined ? undefined : Number(spec.from) * size,
    spec.to === undefined ? undefined : Number(spec.to) * size,
  );
  if (typeof spec.id === 'string') scene.hack.addTarget(spec.id, darkness);
  return darkness;
});

/** Faint one-way platform; `w` tiles wide, optionally blinking (`onMs`/`offMs`). */
registerEntity(
  'platform.ghost',
  (scene, spec) =>
    new GhostPlatform(
      scene,
      spec.x,
      spec.y,
      Number(spec.w ?? 3),
      Number(spec.onMs ?? 2000),
      Number(spec.offMs ?? 0),
    ),
);
