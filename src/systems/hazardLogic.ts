/** Timing and motion rules for hazards. Pure functions, no Phaser. */

export type LaserPhase = 'on' | 'warn' | 'off';

/**
 * A blinking laser's phase at `elapsedMs`. `warn` is the tail end of the off
 * period: the beam is still harmless but visibly about to fire.
 */
export function laserPhase(
  elapsedMs: number,
  onMs: number,
  offMs: number,
  warnMs: number,
): LaserPhase {
  if (offMs <= 0) return 'on';
  const cycle = onMs + offMs;
  const t = ((elapsedMs % cycle) + cycle) % cycle;
  if (t < onMs) return 'on';
  return t >= cycle - Math.min(warnMs, offMs) ? 'warn' : 'off';
}

/** Ping-pong between 0 and `range`, having travelled `travelled` pixels. */
export function sweepOffset(travelled: number, range: number): number {
  if (range <= 0) return 0;
  const t = ((travelled % (range * 2)) + range * 2) % (range * 2);
  return t <= range ? t : range * 2 - t;
}

/** How far below the respawn point the goo is pushed back, px. */
export const LEAK_RESPAWN_MARGIN = 192;
/** Minimum head start after a respawn, ms. */
export const LEAK_RESPAWN_GRACE_MS = 1500;

/**
 * The rising surface of a memory leak. `surface` is a world y coordinate, so
 * rising means getting smaller.
 */
export class LeakModel {
  surface: number;
  private waitMs: number;

  constructor(
    private startY: number,
    public speed: number,
    delayMs: number,
  ) {
    this.surface = startY;
    this.waitMs = delayMs;
  }

  update(deltaMs: number): void {
    const rising = Math.max(0, deltaMs - this.waitMs);
    this.waitMs = Math.max(0, this.waitMs - deltaMs);
    this.surface = Math.max(0, this.surface - (Math.max(0, this.speed) * rising) / 1000);
  }

  /** Back the goo off so a respawn never lands in it (no death loop). */
  pushBack(respawnY: number): void {
    const safe = Math.min(this.startY, respawnY + LEAK_RESPAWN_MARGIN);
    this.surface = Math.max(this.surface, safe);
    this.waitMs = LEAK_RESPAWN_GRACE_MS;
  }
}
