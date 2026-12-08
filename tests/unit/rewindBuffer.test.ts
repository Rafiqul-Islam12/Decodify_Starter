import { describe, expect, it } from 'vitest';
import { REWIND_MIN_MS, REWIND_WINDOW_MS, RewindBuffer } from '@/systems/RewindBuffer';

const at = (t: number) => ({ t, x: t, y: -t, vx: 1, vy: 2, flipX: false });

/** Record one snapshot every 100 ms from 0 to `until`. */
function filled(until: number): RewindBuffer {
  const buffer = new RewindBuffer();
  for (let t = 0; t <= until; t += 100) buffer.record(at(t));
  return buffer;
}

describe('RewindBuffer', () => {
  it('has nowhere to go when empty', () => {
    expect(new RewindBuffer().target(5000)).toBeUndefined();
  });

  it('refuses until there is enough history', () => {
    const buffer = new RewindBuffer();
    buffer.record(at(1000));
    expect(buffer.target(1000 + REWIND_MIN_MS - 1)).toBeUndefined();
    expect(buffer.target(1000 + REWIND_MIN_MS)?.t).toBe(1000);
  });

  it('lands on the oldest snapshot', () => {
    expect(filled(900).target(900)).toEqual(at(0));
  });

  it('never reaches further back than the window', () => {
    const buffer = filled(5000);
    expect(buffer.target(5000)?.t).toBe(5000 - REWIND_WINDOW_MS);
    expect(buffer.samples).toHaveLength(REWIND_WINDOW_MS / 100 + 1);
  });

  it('forgets everything when cleared', () => {
    const buffer = filled(900);
    buffer.clear();
    expect(buffer.samples).toHaveLength(0);
    expect(buffer.target(900)).toBeUndefined();
  });
});

describe('RewindBuffer safe target', () => {
  it('skips snapshots that are no longer safe (e.g. now under the goo)', () => {
    const buffer = new RewindBuffer(2000, 250);
    for (let t = 0; t <= 1000; t += 100) {
      buffer.record({ t, x: t, y: 1000 - t, vx: 0, vy: 0, flipX: false });
    }
    // Goo surface at y=600: anything with y >= 600 - margin is unsafe.
    const target = buffer.target(1000, (s) => s.y < 560);
    expect(target?.t).toBe(500);
  });

  it('returns nothing when every old-enough snapshot is unsafe', () => {
    const buffer = new RewindBuffer(2000, 250);
    for (let t = 0; t <= 1000; t += 100) buffer.record({ t, x: 0, y: 0, vx: 0, vy: 0, flipX: false });
    expect(buffer.target(1000, () => false)).toBeUndefined();
  });
});
