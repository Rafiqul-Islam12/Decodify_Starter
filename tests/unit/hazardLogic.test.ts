import { describe, expect, it } from 'vitest';
import {
  LEAK_RESPAWN_GRACE_MS,
  LEAK_RESPAWN_MARGIN,
  LeakModel,
  laserPhase,
  sweepOffset,
} from '@/systems/hazardLogic';

describe('laserPhase', () => {
  it('stays on when there is no off time', () => {
    expect(laserPhase(12345, 1000, 0, 400)).toBe('on');
  });

  it('cycles on, off, then warns before firing again', () => {
    const phase = (t: number) => laserPhase(t, 1000, 1500, 400);
    expect(phase(0)).toBe('on');
    expect(phase(999)).toBe('on');
    expect(phase(1000)).toBe('off');
    expect(phase(2100)).toBe('warn');
    expect(phase(2500)).toBe('on');
  });
});

describe('sweepOffset', () => {
  it('ping-pongs inside the range', () => {
    expect([0, 50, 100, 150, 200, 250].map((d) => sweepOffset(d, 100))).toEqual([
      0, 50, 100, 50, 0, 50,
    ]);
    expect(sweepOffset(75, 0)).toBe(0);
  });
});

describe('LeakModel', () => {
  it('waits out its delay, then rises at its speed', () => {
    const leak = new LeakModel(1000, 20, 500);
    leak.update(500);
    expect(leak.surface).toBe(1000);
    leak.update(1000);
    expect(leak.surface).toBe(980);
  });

  it('stops when its speed is hacked to zero', () => {
    const leak = new LeakModel(1000, 20, 0);
    leak.speed = 0;
    leak.update(5000);
    expect(leak.surface).toBe(1000);
  });

  it('backs off below the respawn point and pauses', () => {
    const leak = new LeakModel(2000, 100, 0);
    leak.update(15000);
    expect(leak.surface).toBe(500);
    leak.pushBack(800);
    expect(leak.surface).toBe(800 + LEAK_RESPAWN_MARGIN);
    leak.update(LEAK_RESPAWN_GRACE_MS);
    expect(leak.surface).toBe(800 + LEAK_RESPAWN_MARGIN);
  });

  it('never drops below where it began, and never rises on a respawn', () => {
    const leak = new LeakModel(1000, 100, 0);
    leak.pushBack(950);
    expect(leak.surface).toBe(1000);
    leak.pushBack(100);
    expect(leak.surface).toBe(1000);
  });
});
