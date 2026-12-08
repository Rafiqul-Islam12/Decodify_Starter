import { SAVE_KEY } from '@/config/game';

/** Minimal storage interface so the save system is testable in Node. */
export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

export interface BestEntry {
  coins: number;
  score: number;
  /** Fastest clear without assist mode, ms. */
  timeMs?: number;
  /** Best rank earned: S, A or B. */
  rank?: string;
}

/** A recorded best run: Patch's position every GHOST_STEP_MS, flattened x,y pairs. */
export interface GhostRun {
  timeMs: number;
  points: number[];
}

export const GHOST_STEP_MS = 100;
const GHOST_KEY = 'decodify.ghost.v1';
const RANKS = ['B', 'A', 'S'];

export interface SaveData {
  version: 1;
  /** Level ids the player may enter. */
  unlocked: string[];
  /** Personal bests per level id. */
  best: Record<string, BestEntry>;
  /** Collected command fragments (see systems/exploits). */
  fragments: string[];
}

const DEFAULT_UNLOCKED = ['1-1'];

function defaultSave(): SaveData {
  return { version: 1, unlocked: [...DEFAULT_UNLOCKED], best: {}, fragments: [] };
}

function detectStorage(): StorageLike | null {
  try {
    if (typeof window === 'undefined') return null;
    if (typeof localStorage === 'undefined') return null;
    return localStorage;
  } catch {
    return null;
  }
}

/**
 * Progress persistence. Deliberately boring: one JSON blob, one version field.
 *
 * If you add fields later, bump `version` and extend `migrate()` so old saves
 * keep working instead of silently resetting a participant's progress.
 */
export class SaveManager {
  private data: SaveData;

  constructor(private storage: StorageLike | null = detectStorage()) {
    this.data = this.load();
  }

  private load(): SaveData {
    if (!this.storage) return defaultSave();
    try {
      const raw = this.storage.getItem(SAVE_KEY);
      if (!raw) return defaultSave();
      return this.migrate(JSON.parse(raw) as Partial<SaveData>);
    } catch {
      return defaultSave();
    }
  }

  private migrate(raw: Partial<SaveData>): SaveData {
    if (raw.version !== 1) return defaultSave();
    return {
      version: 1,
      unlocked:
        Array.isArray(raw.unlocked) && raw.unlocked.length > 0
          ? [...new Set([...DEFAULT_UNLOCKED, ...raw.unlocked])]
          : [...DEFAULT_UNLOCKED],
      best: raw.best && typeof raw.best === 'object' ? raw.best : {},
      fragments: Array.isArray(raw.fragments)
        ? raw.fragments.filter((f) => typeof f === 'string')
        : [],
    };
  }

  private persist(): void {
    if (!this.storage) return;
    try {
      this.storage.setItem(SAVE_KEY, JSON.stringify(this.data));
    } catch {
      // Private mode / quota — progress simply will not persist.
    }
  }

  get snapshot(): SaveData {
    return {
      version: this.data.version,
      unlocked: [...this.data.unlocked],
      best: { ...this.data.best },
      fragments: [...this.data.fragments],
    };
  }

  isUnlocked(levelId: string): boolean {
    return this.data.unlocked.includes(levelId);
  }

  unlock(levelId: string): void {
    if (this.isUnlocked(levelId)) return;
    this.data.unlocked.push(levelId);
    this.persist();
  }

  /** Unlock every provided level id (used by the Level Select judge shortcut). */
  unlockAll(levelIds: string[]): void {
    let changed = false;
    for (const id of levelIds) {
      if (!this.isUnlocked(id)) {
        this.data.unlocked.push(id);
        changed = true;
      }
    }
    if (changed) this.persist();
  }

  bestFor(levelId: string): BestEntry | undefined {
    return this.data.best[levelId];
  }

  /** Merge a finished run into the bests. Returns true when the time is a new best. */
  recordBest(levelId: string, entry: BestEntry): boolean {
    const previous = this.data.best[levelId];
    const newTime =
      entry.timeMs !== undefined && (previous?.timeMs === undefined || entry.timeMs < previous.timeMs);
    const rank =
      RANKS.indexOf(entry.rank ?? '') > RANKS.indexOf(previous?.rank ?? '') ? entry.rank : previous?.rank;
    this.data.best[levelId] = {
      coins: Math.max(previous?.coins ?? 0, entry.coins),
      score: Math.max(previous?.score ?? 0, entry.score),
      ...(newTime ? { timeMs: entry.timeMs } : previous?.timeMs !== undefined ? { timeMs: previous.timeMs } : {}),
      ...(rank ? { rank } : {}),
    };
    this.persist();
    return newTime;
  }

  /* ------------------------------------------------- speedrun ghost */

  private ghosts(): Record<string, GhostRun> {
    if (!this.storage) return this.memoryGhosts;
    try {
      const raw = JSON.parse(this.storage.getItem(GHOST_KEY) ?? '{}') as Record<string, GhostRun>;
      return raw && typeof raw === 'object' ? raw : {};
    } catch {
      return {};
    }
  }

  private memoryGhosts: Record<string, GhostRun> = {};

  ghostFor(levelId: string): GhostRun | undefined {
    const ghost = this.ghosts()[levelId];
    return ghost && Array.isArray(ghost.points) && typeof ghost.timeMs === 'number' ? ghost : undefined;
  }

  saveGhost(levelId: string, run: GhostRun): void {
    const all = this.ghosts();
    all[levelId] = run;
    if (!this.storage) return;
    try {
      this.storage.setItem(GHOST_KEY, JSON.stringify(all));
    } catch {
      // Quota: the ghost is a nice-to-have.
    }
  }

  hasFragment(id: string): boolean {
    return this.data.fragments.includes(id);
  }

  collectFragment(id: string): void {
    if (this.hasFragment(id)) return;
    this.data.fragments.push(id);
    this.persist();
  }

  reset(): void {
    this.data = defaultSave();
    this.persist();
    this.memoryGhosts = {};
    try {
      this.storage?.removeItem(GHOST_KEY);
    } catch {
      // ignore
    }
  }
}

export const save = new SaveManager();
