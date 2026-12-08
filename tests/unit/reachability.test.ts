import { describe, expect, it } from 'vitest';
import { TUNING } from '@/config/physics';
import { SECRET_LEVEL, WORLDS } from '@/levels/worlds';
import { LEAK_RESPAWN_MARGIN, LeakModel } from '@/systems/hazardLogic';
import {
  checkMove,
  envelopeSummary,
  maxJumpHeight,
  reachAt,
  travelForGap,
} from '@/systems/jumpEnvelope';
import { analyzeLevel, pathTo } from '@/systems/reachability';
import type { LevelDef } from '@/types';

const TILE = 32;
const levels: LevelDef[] = [...WORLDS.flatMap((w) => w.levels), SECRET_LEVEL];
const byId = (id: string) => levels.find((l) => l.id === id)!;

describe('jump envelope (from src/config/physics.ts)', () => {
  const env = envelopeSummary(TUNING);

  it('matches the textbook formula within a frame of rounding', () => {
    // v²/2g = 650²/3800 ≈ 111 px; Arcade's 60 Hz step lands a few px lower.
    expect(env.textbookHeightPx).toBeCloseTo(111.18, 1);
    expect(env.maxHeightPx).toBeGreaterThan(100);
    expect(env.maxHeightPx).toBeLessThanOrEqual(env.textbookHeightPx);
  });

  it('clears a 3-tile step with margin but not a 4-tile one', () => {
    expect(maxJumpHeight(TUNING)).toBeGreaterThanOrEqual(3 * TILE + 8);
    expect(maxJumpHeight(TUNING)).toBeLessThan(4 * TILE);
  });

  it('crosses a 5-tile gap on foot and a wider one with the air dash', () => {
    expect(checkMove(TUNING, 5 * TILE, 0)).toMatchObject({ ok: true, needsDash: false });
    expect(checkMove(TUNING, 7 * TILE, 0)).toMatchObject({ ok: true, needsDash: true });
    expect(checkMove(TUNING, 12 * TILE, 0).ok).toBe(false);
    expect(reachAt(TUNING, 0, { dash: true })).toBeGreaterThan(reachAt(TUNING, 0));
  });

  it('a body overhanging both edges needs less travel than the gap', () => {
    expect(travelForGap(64)).toBeLessThan(64);
    expect(travelForGap(0)).toBe(0);
  });
});

describe('every shipped level is completable with margin', () => {
  it.each(levels.map((l) => [l.id, l] as const))('%s', (_id, level) => {
    const result = analyzeLevel(level, TUNING);
    expect(result.errors).toEqual([]);
    expect(result.completable).toBe(true);
  });
});

describe('the jumps the audit called out', () => {
  const climb = (levelId: string, fromRow: number, toRow: number, col: number) => {
    const result = analyzeLevel(byId(levelId), TUNING);
    const target = result.ledges.find((l) => l.row === toRow && col >= l.c0 && col <= l.c1);
    expect(target, `${levelId}: ledge at row ${toRow}, col ${col}`).toBeDefined();
    const path = pathTo(result, target!);
    const hop = path.find((h) => h.to === target);
    expect(hop, `${levelId}: no fair hop onto row ${toRow}`).toBeDefined();
    expect(hop!.from.row).toBeGreaterThanOrEqual(fromRow - 3);
    expect(hop!.margin).toBeGreaterThanOrEqual(8);
    return hop!;
  };

  it('1-3: the routes.tbl block climb over the firewall', () => {
    climb('1-3', 14, 11, 85); // floor -> first block (3 tiles up)
    climb('1-3', 11, 8, 89); // -> second block
    climb('1-3', 8, 6, 95); // -> bridge over the gate
  });

  it('1-4: the high ghost platforms to the fragment', () => {
    climb('1-4', 14, 11, 39);
    climb('1-4', 11, 8, 44);
  });

  it('1-5: the final climb out of the core dump', () => {
    climb('1-5', 14, 11, 128);
    climb('1-5', 11, 8, 135);
    climb('1-5', 8, 5, 146);
  });

  it('1-2: every ledge of the heap climb', () => {
    const result = analyzeLevel(byId('1-2'), TUNING);
    expect(result.completable).toBe(true);
    for (const hop of result.hops) expect(hop.rise).toBeLessThanOrEqual(3 * TILE);
  });
});

describe('memory leak (goo) fairness', () => {
  const leaks = levels.flatMap((level) =>
    (level.objects ?? [])
      .filter((o) => o.type === 'hazard.leak')
      .map((leak) => ({ level, leak })),
  );

  it.each(leaks.map(({ level, leak }) => [level.id, level, leak] as const))(
    '%s: a checkpoint respawn is never inside or under the goo',
    (_id, level, leak) => {
      const startSurface = (leak.y + 0.5) * TILE - TILE / 2;
      const checkpoints = (level.objects ?? []).filter((o) => o.type === 'checkpoint');
      for (const cp of checkpoints) {
        const model = new LeakModel(startSurface, Number(leak.speed ?? 24), 0);
        model.update(10 * 60 * 1000); // worst case: the goo has filled the level
        const spawnY = (cp.y + 0.5) * TILE;
        model.pushBack(spawnY);
        const feet = spawnY + 12;
        expect(model.surface).toBeGreaterThan(feet);
        expect(model.surface).toBeGreaterThanOrEqual(Math.min(startSurface, spawnY + LEAK_RESPAWN_MARGIN));
        // ...and it waits before rising again.
        const before = model.surface;
        model.update(1000);
        expect(model.surface).toBe(before);
      }
    },
  );

  it.each(leaks.map(({ level, leak }) => [level.id, level, leak] as const))(
    '%s: the goo rises slower than a steady climb',
    (_id, _level, leak) => {
      // One 3-tile ledge every ~1.2 s is a relaxed pace; the goo must be slower.
      const climbSpeed = (3 * TILE) / 1.2;
      expect(Number(leak.speed)).toBeLessThan(climbSpeed / 2);
    },
  );
});
