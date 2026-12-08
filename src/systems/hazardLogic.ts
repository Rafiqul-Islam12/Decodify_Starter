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
