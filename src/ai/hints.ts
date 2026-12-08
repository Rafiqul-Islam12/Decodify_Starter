/**
 * Adaptive hints: ECHO escalates nudge -> clue -> solution, using the level's
 * authored `hints` array as the fallback text and as grounding for the model.
 *
 * Pure logic, no Phaser: the game reports deaths (with an "area" label) and
 * idling, and the ladder answers which rung to show, if any.
 */

export type HintStage = 1 | 2 | 3;

export const FIRST_HINT_DEATHS = 3;
/** Further deaths in the same area before the next rung. */
export const NEXT_HINT_DEATHS = 2;
/** Idle hints are at least this far apart, ms. */
export const IDLE_HINT_GAP_MS = 20_000;

export class HintLadder {
  private stage = 0;
  private deaths = new Map<string, number>();
  /** Death count in an area when it last advanced the ladder. */
  private advancedAt = new Map<string, number>();
  private lastHintAt = -Infinity;

  constructor(private clock: () => number = () => Date.now()) {}

  reset(): void {
    this.stage = 0;
    this.deaths.clear();
    this.advancedAt.clear();
    this.lastHintAt = -Infinity;
  }

  get current(): number {
    return this.stage;
  }

  deathsIn(area: string): number {
    return this.deaths.get(area) ?? 0;
  }

  /** A death in `area`. Returns the rung to show now, or null. */
  onDeath(area: string): HintStage | null {
    const count = this.deathsIn(area) + 1;
    this.deaths.set(area, count);
    const last = this.advancedAt.get(area);
    const due = last === undefined ? count >= FIRST_HINT_DEATHS : count - last >= NEXT_HINT_DEATHS;
    if (!due || this.stage >= 3) return null;
    this.advancedAt.set(area, count);
    return this.advance();
  }

  /** Idling near a puzzle. Returns the rung to show, or null if too soon. */
  onIdle(): HintStage | null {
    if (this.clock() - this.lastHintAt < IDLE_HINT_GAP_MS || this.stage >= 3) return null;
    return this.advance();
  }

  /** The player asked (H). Always answers: the next rung, or the solution again. */
  onRequest(): HintStage {
    return this.stage >= 3 ? this.mark(3) : this.advance();
  }

  private advance(): HintStage {
    return this.mark(Math.min(3, this.stage + 1) as HintStage);
  }

  private mark(stage: HintStage): HintStage {
    this.stage = stage;
    this.lastHintAt = this.clock();
    return stage;
  }
}

/** The authored text for a rung, with a safe default for levels without hints. */
export function hintText(hints: readonly string[] | undefined, stage: HintStage): string {
  const text = hints?.[stage - 1];
  if (text && text.trim() !== '') return text;
  return [
    'Look for cyan things: they can be hacked with E.',
    'Red walls are corrupted: SHIFT dashes through them.',
    'Collect tokens first, then buy the fix at the nearest terminal.',
  ][stage - 1];
}
