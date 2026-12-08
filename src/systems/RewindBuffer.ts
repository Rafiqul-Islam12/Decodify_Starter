/** The rolling history behind the Rewind ability. No Phaser. */

/** How far back a rewind reaches, ms. */
export const REWIND_WINDOW_MS = 2000;
/** A rewind needs at least this much recorded history to be worth a charge. */
export const REWIND_MIN_MS = 250;

export interface Snapshot {
  t: number;
  x: number;
  y: number;
  vx: number;
  vy: number;
  flipX: boolean;
}

export class RewindBuffer {
  private history: Snapshot[] = [];

  constructor(
    private windowMs = REWIND_WINDOW_MS,
    private minMs = REWIND_MIN_MS,
  ) {}

  /** Oldest first. */
  get samples(): readonly Snapshot[] {
    return this.history;
  }

  /** Append a snapshot and forget everything older than the window. */
  record(snapshot: Snapshot): void {
    this.history.push(snapshot);
    const cutoff = snapshot.t - this.windowMs;
    while (this.history.length > 0 && this.history[0].t < cutoff) this.history.shift();
  }

  /** Where a rewind at `time` would land, or undefined if there is too little history. */
  target(time: number): Snapshot | undefined {
    const oldest = this.history[0];
    return oldest && time - oldest.t >= this.minMs ? oldest : undefined;
  }

  clear(): void {
    this.history = [];
  }
}
