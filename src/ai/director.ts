import { aiAvailable, askJson } from '@/ai/client';
import type { DeathCause } from '@/types';

/**
 * The Glitch Director: after repeated deaths in one area it quietly retunes
 * that level. The model proposes tweaks with askJson; a strict guard and hard
 * clamps keep them inside "assist, never trivialise". Offline (or on a bad
 * reply) a rule table makes the same kind of decision.
 */

/** Hard limits. Multipliers are cumulative per level and never go below these. */
export const DIRECTOR_LIMITS = {
  minEnemySpeed: 0.6,
  minGooSpeed: 0.6,
  maxTokensPerLevel: 3,
  maxInterventionsPerArea: 2,
  /** Deaths in one area before the first intervention. */
  firstAt: 3,
  /** Further deaths in that area before the second. */
  every: 3,
} as const;

export interface DirectorTweak {
  /** Multiplier for enemy patrol speed, 0.6..1. */
  enemySpeed: number;
  /** Multiplier for rising goo, 0.6..1. */
  gooSpeed: number;
  /** Add one save terminal shortly before the death area. */
  extraCheckpoint: boolean;
  /** Drop this many code tokens near the respawn point, 0..3. */
  extraTokens: number;
  /** Optional ECHO line announcing it. */
  line?: string;
}

export interface DirectorInput {
  cause: DeathCause;
  deathsHere: number;
  /** Tokens in the wallet. */
  tokens: number;
  /** Price of the cheapest unpaid option at the nearest terminal ahead (0 if none). */
  tokensNeeded: number;
  /** A save terminal already sits within a few tiles before the death area. */
  checkpointNearby: boolean;
  hasEnemies: boolean;
  hasGoo: boolean;
}

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

/** Strict shape check for the model's reply. Unknown keys are rejected. */
export function isDirectorTweak(value: unknown): value is DirectorTweak {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return false;
  const v = value as Record<string, unknown>;
  const allowed = ['enemySpeed', 'gooSpeed', 'extraCheckpoint', 'extraTokens', 'line'];
  if (Object.keys(v).some((k) => !allowed.includes(k))) return false;
  const num = (x: unknown) => typeof x === 'number' && Number.isFinite(x);
  return (
    num(v.enemySpeed) &&
    num(v.gooSpeed) &&
    typeof v.extraCheckpoint === 'boolean' &&
    num(v.extraTokens) &&
    (v.line === undefined || typeof v.line === 'string')
  );
}

/** Force any tweak inside the hard limits. */
export function clampTweak(t: DirectorTweak): DirectorTweak {
  return {
    enemySpeed: clamp(t.enemySpeed, DIRECTOR_LIMITS.minEnemySpeed, 1),
    gooSpeed: clamp(t.gooSpeed, DIRECTOR_LIMITS.minGooSpeed, 1),
    extraCheckpoint: t.extraCheckpoint,
    extraTokens: clamp(Math.round(t.extraTokens), 0, DIRECTOR_LIMITS.maxTokensPerLevel),
    line: typeof t.line === 'string' ? t.line.slice(0, 110) : undefined,
  };
}

/** The offline brain: one targeted, modest change per intervention. */
export function ruleTweak(input: DirectorInput): DirectorTweak {
  const tweak: DirectorTweak = { enemySpeed: 1, gooSpeed: 1, extraCheckpoint: false, extraTokens: 0 };
  const short = Math.max(0, input.tokensNeeded - input.tokens);
  if (short > 0) tweak.extraTokens = Math.min(DIRECTOR_LIMITS.maxTokensPerLevel, short);
  switch (input.cause) {
    case 'goo':
      if (input.hasGoo) tweak.gooSpeed = 0.8;
      break;
    case 'enemy':
      if (input.hasEnemies) tweak.enemySpeed = 0.75;
      break;
    default:
      if (!input.checkpointNearby) tweak.extraCheckpoint = true;
      else if (input.hasEnemies) tweak.enemySpeed = 0.85;
  }
  // Nothing applicable: a save point is always a fair, non-trivialising help.
  if (
    tweak.enemySpeed === 1 &&
    tweak.gooSpeed === 1 &&
    !tweak.extraCheckpoint &&
    tweak.extraTokens === 0
  ) {
    tweak.extraCheckpoint = !input.checkpointNearby;
    if (!tweak.extraCheckpoint) tweak.extraTokens = 1;
  }
  return tweak;
}

export function directorPrompt(input: DirectorInput): string {
  return [
    'You are the Glitch Director of a 2D platformer. The player keeps dying in one area.',
    `Situation: ${JSON.stringify(input)}`,
    'Propose a SMALL assist. Reply with JSON only:',
    '{"enemySpeed": 0.6-1, "gooSpeed": 0.6-1, "extraCheckpoint": true|false, "extraTokens": 0-3, "line": "<one witty line, max 12 words>"}',
    'Rules: change at most two things; 1 means unchanged; only slow goo if hasGoo, enemies if hasEnemies;',
    'tokens only if tokens < tokensNeeded; never make it trivial.',
  ].join('\n');
}

/**
 * Decide an intervention. Model first (4 s cap), rules otherwise.
 * Always resolves with a clamped tweak.
 */
export async function decideTweak(
  input: DirectorInput,
  ask: typeof askJson = askJson,
): Promise<{ tweak: DirectorTweak; source: 'ai' | 'rules' }> {
  if (aiAvailable()) {
    const reply = await ask<DirectorTweak>(directorPrompt(input), isDirectorTweak, {
      temperature: 0.3,
      timeoutMs: 4000,
      maxTokens: 120,
    });
    if (reply) {
      const tweak = clampTweak(reply);
      // Respect the facts even if the model did not.
      if (!input.hasGoo) tweak.gooSpeed = 1;
      if (!input.hasEnemies) tweak.enemySpeed = 1;
      if (input.tokens >= input.tokensNeeded) tweak.extraTokens = 0;
      return { tweak, source: 'ai' };
    }
  }
  return { tweak: clampTweak(ruleTweak(input)), source: 'rules' };
}

/* --------------------------------------------------- per-level state */

export interface AssistPlacement {
  x: number;
  y: number;
}

/**
 * What the Director has changed in the current level. Survives level
 * restarts (death without a checkpoint), cleared when another level starts.
 */
export class AssistState {
  levelId = '';
  enemyScale = 1;
  gooScale = 1;
  tokensGranted = 0;
  checkpoints: AssistPlacement[] = [];
  coins: AssistPlacement[] = [];
  private interventions = new Map<string, number>();
  private deathsAtLast = new Map<string, number>();

  forLevel(levelId: string): void {
    if (levelId === this.levelId) return;
    this.levelId = levelId;
    this.enemyScale = 1;
    this.gooScale = 1;
    this.tokensGranted = 0;
    this.checkpoints = [];
    this.coins = [];
    this.interventions.clear();
    this.deathsAtLast.clear();
  }

  /** Should the Director step in after this many deaths in `area`? */
  due(area: string, deathsHere: number): boolean {
    const count = this.interventions.get(area) ?? 0;
    if (count >= DIRECTOR_LIMITS.maxInterventionsPerArea) return false;
    const last = this.deathsAtLast.get(area);
    return last === undefined
      ? deathsHere >= DIRECTOR_LIMITS.firstAt
      : deathsHere - last >= DIRECTOR_LIMITS.every;
  }

  /** Book an intervention (call when it is decided, before it is applied). */
  mark(area: string, deathsHere: number): void {
    this.interventions.set(area, (this.interventions.get(area) ?? 0) + 1);
    this.deathsAtLast.set(area, deathsHere);
  }

  /** Merge a tweak under the hard floors. Returns what actually changed. */
  apply(tweak: DirectorTweak): { enemy: boolean; goo: boolean; tokens: number; checkpoint: boolean } {
    const enemy = Math.max(DIRECTOR_LIMITS.minEnemySpeed, this.enemyScale * tweak.enemySpeed);
    const goo = Math.max(DIRECTOR_LIMITS.minGooSpeed, this.gooScale * tweak.gooSpeed);
    const tokens = Math.max(
      0,
      Math.min(tweak.extraTokens, DIRECTOR_LIMITS.maxTokensPerLevel - this.tokensGranted),
    );
    const changed = {
      enemy: enemy < this.enemyScale,
      goo: goo < this.gooScale,
      tokens,
      checkpoint: tweak.extraCheckpoint,
    };
    this.enemyScale = enemy;
    this.gooScale = goo;
    this.tokensGranted += tokens;
    return changed;
  }
}

export const assist = new AssistState();
