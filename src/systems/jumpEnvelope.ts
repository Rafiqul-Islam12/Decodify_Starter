/**
 * The jump envelope: how high and how far Patch can get, computed from the
 * live physics numbers. Pure, no Phaser, so tests, the level reachability
 * check and the procedural level generator all share one source of truth.
 *
 * The simulation copies Arcade Physics' fixed 60 Hz step (velocity first, then
 * position), so the numbers match what the game really does, which is a few
 * pixels lower than the textbook `v² / 2g`.
 */

export interface EnvelopeTuning {
  gravity: number;
  maxFall: number;
  maxRun: number;
  jumpVelocity: number;
  dashSpeed: number;
  dashMs: number;
}

export interface TrajectoryPoint {
  /** Horizontal distance travelled, px. */
  x: number;
  /** Height above the take-off surface, px (negative = below it). */
  h: number;
}

const STEP = 1 / 60;
/** Never simulate deeper than this below the take-off surface. */
const MAX_DROP = 22 * 32;

/** Patch's collision box width (src/content/player.ts). */
export const PLAYER_BODY_WIDTH = 16;
/** Required safety margin for a jump to count as fair, px. */
export const ENVELOPE_MARGIN = 8;

export interface JumpOptions {
  /** Upward launch speed, px/s. Defaults to `jumpVelocity`; springs pass their own. */
  launch?: number;
  /** Gravity multiplier (gravity zones). */
  gravityScale?: number;
  /** Spend the one air dash at the top of the arc. */
  dash?: boolean;
}

/** One jump at full speed, frame by frame, until it falls `MAX_DROP` below the start. */
export function simulateJump(t: EnvelopeTuning, options: JumpOptions = {}): TrajectoryPoint[] {
  const gravity = t.gravity * Math.max(0.05, options.gravityScale ?? 1);
  let vy = options.launch ?? t.jumpVelocity;
  let vx = t.maxRun;
  let x = 0;
  let h = 0;
  let dashLeft = options.dash ? t.dashMs / 1000 : 0;
  let dashing = false;
  const points: TrajectoryPoint[] = [{ x, h }];

  for (let frame = 0; frame < 2000 && h > -MAX_DROP; frame++) {
    if (!dashing && dashLeft > 0 && vy <= 0) dashing = true;
    if (dashing && dashLeft > 0) {
      vx = t.dashSpeed;
      vy = 0;
      dashLeft -= STEP;
      if (dashLeft <= 0) vx = t.maxRun;
    } else {
      vy = Math.max(-t.maxFall, vy - gravity * STEP);
    }
    x += vx * STEP;
    h += vy * STEP;
    points.push({ x, h });
  }
  return points;
}

/** Highest point of a jump, px above the take-off surface. */
export function maxJumpHeight(t: EnvelopeTuning, options: JumpOptions = {}): number {
  return Math.max(...simulateJump(t, { ...options, dash: false }).map((p) => p.h));
}

/**
 * Furthest horizontal distance at which the feet are still at least `rise` px
 * above the take-off surface (negative `rise` = a drop). -Infinity if the jump
 * never gets that high.
 */
export function reachAt(t: EnvelopeTuning, rise: number, options: JumpOptions = {}): number {
  let best = -Infinity;
  for (const point of simulateJump(t, options)) {
    if (point.h >= rise) best = Math.max(best, point.x);
  }
  return best;
}

/**
 * Centre-to-centre distance Patch must travel to cross a gap of `gapPx`
 * between two ledges: the body may hang a little over each edge.
 */
export function travelForGap(gapPx: number): number {
  return Math.max(0, gapPx - PLAYER_BODY_WIDTH + 4);
}

export interface MoveCheck {
  ok: boolean;
  /** True when the move is only possible with the air dash. */
  needsDash: boolean;
  /** Spare pixels of the best option (height or distance, whichever is tighter). */
  margin: number;
}

/**
 * Can Patch get from one ledge onto another `rise` px higher (negative =
 * lower) across a horizontal `gapPx` (0 = directly above), with `margin`
 * pixels to spare?
 */
export function checkMove(
  t: EnvelopeTuning,
  gapPx: number,
  rise: number,
  options: Omit<JumpOptions, 'dash'> = {},
  margin = ENVELOPE_MARGIN,
): MoveCheck {
  const travel = travelForGap(gapPx);
  const spare = (dash: boolean): number => {
    const reach = reachAt(t, rise + margin, { ...options, dash });
    return reach === -Infinity ? -Infinity : reach - travel - margin;
  };
  const plain = spare(false);
  if (plain >= 0) return { ok: true, needsDash: false, margin: plain + margin };
  const dashed = spare(true);
  if (dashed >= 0) return { ok: true, needsDash: true, margin: dashed + margin };
  return { ok: false, needsDash: false, margin: Math.max(plain, dashed) };
}

/** Summary numbers for docs, HUD tuning and the generator. */
export function envelopeSummary(t: EnvelopeTuning) {
  const height = maxJumpHeight(t);
  const flatReach = reachAt(t, 0);
  const dashReach = reachAt(t, 0, { dash: true });
  return {
    maxHeightPx: height,
    textbookHeightPx: (t.jumpVelocity * t.jumpVelocity) / (2 * t.gravity),
    airTimeMs: (2 * t.jumpVelocity * 1000) / t.gravity,
    flatReachPx: flatReach,
    dashReachPx: dashReach,
    dashDistancePx: (t.dashSpeed * t.dashMs) / 1000,
  };
}
