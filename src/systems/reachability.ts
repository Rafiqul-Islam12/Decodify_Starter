import { kindForChar } from '../data/legend';
import { parseTerminalConfig } from './terminalLogic';
import { checkMove, type EnvelopeTuning } from './jumpEnvelope';
import type { LevelDef, SpawnSpec } from '../types';

/**
 * Can a level be finished? A deliberately simple model on top of the jump
 * envelope:
 *
 *  - every place Patch can stand becomes a horizontal *ledge* (tile tops,
 *    one-way platforms, ghost platforms, hackable blocks once bought, moving
 *    platforms over their whole ride, the dropped HUD title);
 *  - a gravity zone that a terminal can flip counts as a bridge across it;
 *  - two ledges connect when the envelope says the jump fits *with margin*;
 *  - the level is completable when the goal's ledge is reachable from the start.
 *
 * Walls are ignored (corrupt walls can be dashed, fake walls are fake), so
 * this is a check for impossible gaps and heights, not a full solver. It is
 * shared by the unit tests and by the Corrupted Sector generator.
 */

const TILE = 32;

export interface Ledge {
  /** Standing row (the empty tile above the surface). */
  row: number;
  c0: number;
  c1: number;
  /** Where it came from, for error messages. */
  source: string;
  /** Launch speed when standing on a spring. */
  launch?: number;
  /** Lowest gravity multiplier a terminal can give this ledge. */
  gravityScale?: number;
}

export interface Hop {
  from: Ledge;
  to: Ledge;
  gapPx: number;
  rise: number;
  needsDash: boolean;
  margin: number;
}

export interface ReachResult {
  completable: boolean;
  ledges: Ledge[];
  reached: Ledge[];
  /** The hops used on the way to every reached ledge (a spanning tree). */
  hops: Hop[];
  errors: string[];
}

function isFloor(kind: string | null): boolean {
  return kind === 'solid' || kind === 'oneway' || kind === 'corrupt';
}

function isBlocking(kind: string | null): boolean {
  return kind === 'solid' || kind === 'corrupt';
}

/** Values a terminal can write into the objects with this id. */
function hackValues(objects: SpawnSpec[], id: unknown): unknown[] {
  if (typeof id !== 'string') return [];
  return objects
    .filter((o) => o.type === 'terminal' && o.target === id)
    .flatMap((o) => parseTerminalConfig(o)?.options.map((opt) => opt.value) ?? []);
}

export function collectLedges(level: LevelDef, springVelocity: number): Ledge[] {
  const ledges: Ledge[] = [];
  const height = level.map.length;
  const width = level.map[0]?.length ?? 0;
  const kind = (c: number, r: number) =>
    r < 0 || r >= height || c < 0 || c >= width ? null : kindForChar(level, level.map[r][c]);

  // Map tiles: runs of standable cells per row.
  for (let r = 0; r < height - 1; r++) {
    let start = -1;
    const close = (end: number) => {
      if (start >= 0) ledges.push({ row: r, c0: start, c1: end, source: `map row ${r + 1}` });
      start = -1;
    };
    for (let c = 0; c <= width; c++) {
      const here = kind(c, r);
      const standable =
        c < width && isFloor(kind(c, r + 1)) && !isBlocking(here) && here !== 'spike';
      if (standable && here === 'spring') {
        close(c - 1);
        ledges.push({ row: r, c0: c, c1: c, source: `spring ${c},${r}`, launch: springVelocity });
        continue;
      }
      if (standable && start < 0) start = c;
      if (!standable) close(c - 1);
    }
  }

  const objects = level.objects ?? [];
  for (const o of objects) {
    const x = Math.floor(o.x);
    const y = Math.floor(o.y);
    const w = Math.max(1, Math.floor(Number(o.w ?? 1)));
    switch (o.type) {
      case 'block.toggle': {
        const canBeSolid = o.solid === true || hackValues(objects, o.id).includes(true);
        if (canBeSolid) ledges.push({ row: y - 1, c0: x, c1: x + w - 1, source: `block ${o.id}` });
        break;
      }
      case 'platform.ghost': {
        const gw = Math.max(1, Math.floor(Number(o.w ?? 3)));
        ledges.push({ row: y - 1, c0: x, c1: x + gw - 1, source: `ghost ${x},${y}` });
        break;
      }
      case 'platform.moving': {
        const dx = Number(o.dx ?? 0);
        const dy = Number(o.dy ?? 0);
        const top = Math.round(o.y + 0.5);
        const lo = Math.min(x - 1, x - 1 + Math.round(dx));
        const hi = Math.max(x + 1, x + 1 + Math.round(dx));
        const rows = dy === 0 ? [top - 1] : [top - 1, top - 1 + Math.round(dy)];
        for (const row of rows) ledges.push({ row, c0: lo, c1: hi, source: `mover ${x},${o.y}` });
        break;
      }
      case 'hud.fall': {
        const half = Math.max(1, Math.round(((level.name.length * 16) / TILE) / 2));
        const lx = Math.floor(Number(o.landX));
        const ly = Math.floor(Number(o.landY));
        ledges.push({ row: ly - 1, c0: lx - half, c1: lx + half, source: 'hud title' });
        break;
      }
      case 'zone.gravity': {
        const zw = Math.max(1, Math.floor(Number(o.w ?? 4)));
        const zh = Math.max(1, Math.floor(Number(o.h ?? 4)));
        const values = [o.gravity, ...hackValues(objects, o.id)].map(Number).filter(Number.isFinite);
        if (values.some((v) => v < 0)) {
          // Fall up, walk the ceiling, drop out the far side: a bridge.
          ledges.push({ row: y + zh - 3, c0: x, c1: x + zw - 1, source: `flip zone ${o.id}` });
        }
        const lowest = Math.min(...values.filter((v) => v > 0), 1);
        if (lowest < 1) {
          for (const ledge of ledges) {
            const inside =
              ledge.c1 >= x && ledge.c0 < x + zw && ledge.row >= y && ledge.row < y + zh;
            if (inside) ledge.gravityScale = Math.min(ledge.gravityScale ?? 1, lowest);
          }
        }
        break;
      }
    }
  }

  return ledges.filter((l) => l.row >= 0 && l.c1 >= l.c0);
}

function ledgeAt(ledges: Ledge[], col: number, row: number): Ledge | undefined {
  // A spawn/goal tile sits on the floor of its tile, or hovers a little above it.
  for (let r = row; r <= row + 2; r++) {
    const hit = ledges.find((l) => l.row === r && col >= l.c0 && col <= l.c1);
    if (hit) return hit;
  }
  return undefined;
}

/** Check one jump between two ledges against the envelope. */
export function hopBetween(t: EnvelopeTuning, from: Ledge, to: Ledge): Hop | null {
  const rise = (from.row - to.row) * TILE;
  let gapCols = 0;
  if (to.c0 > from.c1) gapCols = to.c0 - from.c1 - 1;
  else if (from.c0 > to.c1) gapCols = from.c0 - to.c1 - 1;
  const gapPx = gapCols * TILE;
  const check = checkMove(t, gapPx, rise, {
    launch: from.launch,
    gravityScale: from.gravityScale,
  });
  if (!check.ok) return null;
  return { from, to, gapPx, rise, needsDash: check.needsDash, margin: check.margin };
}

export function analyzeLevel(
  level: LevelDef,
  tuning: EnvelopeTuning & { springVelocity: number },
): ReachResult {
  const ledges = collectLedges(level, tuning.springVelocity);
  const errors: string[] = [];
  const start = ledgeAt(ledges, Math.floor(level.playerStart.x), Math.floor(level.playerStart.y));
  const goalSpec = (level.objects ?? []).find((o) => o.type === 'goal');
  const goal = goalSpec ? ledgeAt(ledges, Math.floor(goalSpec.x), Math.floor(goalSpec.y)) : undefined;

  if (!start) errors.push(`${level.id}: player start is not standing on anything`);
  if (!goal) errors.push(`${level.id}: goal is not standing on anything`);
  if (!start || !goal) return { completable: false, ledges, reached: [], hops: [], errors };

  const reached = new Set<Ledge>([start]);
  const hops: Hop[] = [];
  const queue = [start];
  while (queue.length > 0) {
    const from = queue.shift()!;
    for (const to of ledges) {
      if (reached.has(to)) continue;
      const hop = hopBetween(tuning, from, to);
      if (!hop) continue;
      reached.add(to);
      hops.push(hop);
      queue.push(to);
    }
  }

  const completable = reached.has(goal);
  if (!completable) {
    errors.push(`${level.id}: the goal (${goalSpec!.x}, ${goalSpec!.y}) cannot be reached with margin`);
  }
  return { completable, ledges, reached: [...reached], hops, errors };
}

/** The chain of hops from the start to a ledge, for readable test output. */
export function pathTo(result: ReachResult, target: Ledge): Hop[] {
  const path: Hop[] = [];
  let current: Ledge | undefined = target;
  while (current) {
    const hop = result.hops.find((h) => h.to === current);
    if (!hop) break;
    path.unshift(hop);
    current = hop.from;
  }
  return path;
}
