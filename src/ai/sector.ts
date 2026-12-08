import { aiAvailable, askJson } from '@/ai/client';
import { mulberry32, pick, randInt } from '@/ai/rng';
import { TUNING } from '@/config/physics';
import { analyzeLevel } from '@/systems/reachability';
import { tokenShortfalls } from '@/systems/tokenBudget';
import { validateLevel } from '@/utils/validateLevel';
import type { LevelDef, SpawnSpec, ThemeName } from '@/types';

/**
 * Corrupted Sector: a bonus level that is different every time.
 *
 * 1. The model is asked for a level JSON from a compact schema prompt.
 * 2. The reply must pass validateLevel(), use only whitelisted entity types,
 *    have no token softlock, and pass the jump-envelope reachability check.
 * 3. Otherwise (offline, slow, wrong) a seeded procedural generator builds
 *    one. Same seed, same level; it always returns a valid, completable level.
 */

export const SECTOR_HEIGHT = 17;
const GROUND = 15;
const THEMES: ThemeName[] = ['boot', 'heap', 'network', 'recycle', 'kernel'];
const LEGEND = { '#': 'solid', '=': 'oneway', '^': 'spike', X: 'corrupt' } as const;

/** Entity types a generated level may use. */
export const SECTOR_TYPES = [
  'coin',
  'enemy.walker',
  'enemy.forkbomb',
  'goal',
  'checkpoint',
  'terminal',
  'block.toggle',
  'hazard.firewall',
  'platform.ghost',
  'dev.comment',
] as const;

export const SECTOR_HINTS: [string, string, string] = [
  'Same rules as everywhere: red dashes, cyan hacks, gold is a secret.',
  'Tokens before each terminal pay for the bridge after it. Firewalls blink.',
  'Collect every token, press E at each bridge terminal, dash red walls, time the lasers.',
];

/* ------------------------------------------------------ full check */

export interface SectorCheck {
  ok: boolean;
  errors: string[];
}

/** Everything a generated level must satisfy before it is allowed to load. */
export function checkSector(raw: unknown): SectorCheck {
  const { errors } = validateLevel(raw, 'sector');
  if (errors.length > 0) return { ok: false, errors };
  const level = raw as LevelDef;
  const problems: string[] = [];
  const width = level.map[0].length;
  if (width < 40 || width > 160) problems.push(`map is ${width} wide; use 40-160`);
  if (level.map.length < 12 || level.map.length > 24) problems.push('map must be 12-24 rows');
  for (const o of level.objects ?? []) {
    if (!(SECTOR_TYPES as readonly string[]).includes(o.type)) problems.push(`unknown object type ${o.type}`);
  }
  for (const short of tokenShortfalls(level)) {
    problems.push(`${short.terminal} needs ${short.needed} tokens, only ${short.available} before it`);
  }
  const reach = analyzeLevel(level, TUNING);
  problems.push(...reach.errors);
  return { ok: problems.length === 0, errors: problems };
}

/* ------------------------------------------------ procedural builder */

type Segment = 'flat' | 'gap' | 'step' | 'oneway' | 'spikes' | 'walker' | 'firewall' | 'corrupt' | 'terminal' | 'ghost' | 'forkbomb';

class Builder {
  ground: Array<number | null> = [];
  objects: SpawnSpec[] = [];
  oneways: Array<{ row: number; c0: number; c1: number }> = [];
  spikes: Array<{ row: number; col: number }> = [];
  corrupt: number[] = [];
  coinsPlaced = 0;
  tokensSpent = 0;
  terminals = 0;
  lastCheckpoint = 0;
  g = GROUND;

  constructor(private rng: () => number) {}

  get col(): number {
    return this.ground.length;
  }

  flat(len: number, coins = 0): number {
    const start = this.col;
    for (let i = 0; i < len; i++) this.ground.push(this.g);
    const spots = Math.min(coins, len - 1);
    for (let i = 0; i < spots; i++) this.coin(start + 1 + Math.floor((i * (len - 1)) / Math.max(1, spots)), this.g - 1);
    return start;
  }

  pit(len: number): number {
    const start = this.col;
    for (let i = 0; i < len; i++) this.ground.push(null);
    return start;
  }

  coin(x: number, y: number): void {
    this.objects.push({ type: 'coin', x, y });
    this.coinsPlaced += 1;
  }

  maybeCheckpoint(): void {
    if (this.col - this.lastCheckpoint < 22) return;
    const x = this.flat(3);
    this.objects.push({ type: 'checkpoint', x: x + 1, y: this.g - 1 });
    this.lastCheckpoint = this.col;
  }

  segment(kind: Segment): void {
    const r = this.rng;
    switch (kind) {
      case 'flat':
        this.flat(randInt(r, 4, 7), randInt(r, 1, 3));
        break;
      case 'gap':
        this.pit(randInt(r, 2, 4));
        this.flat(3, 1);
        break;
      case 'step': {
        const up = this.g >= 14 ? true : this.g <= 11 ? false : r() < 0.5;
        this.g = Math.min(GROUND, Math.max(11, this.g + (up ? -randInt(r, 1, 2) : randInt(r, 1, 2))));
        this.flat(randInt(r, 4, 6), 2);
        break;
      }
      case 'oneway': {
        const width = randInt(r, 6, 8);
        const start = this.pit(width);
        const c0 = start + Math.floor((width - 3) / 2);
        this.oneways.push({ row: this.g - 2, c0, c1: c0 + 2 });
        this.coin(c0 + 1, this.g - 4);
        this.flat(3, 1);
        break;
      }
      case 'spikes': {
        const start = this.flat(6, 1);
        this.spikes.push({ row: this.g - 1, col: start + 2 }, { row: this.g - 1, col: start + 3 });
        this.objects = this.objects.filter((o) => !(o.type === 'coin' && o.y === this.g - 1 && (o.x === start + 2 || o.x === start + 3)));
        this.coin(start + 2, this.g - 4);
        break;
      }
      case 'walker': {
        const start = this.flat(8, 2);
        this.objects.push({ type: 'enemy.walker', x: start + 5, y: this.g - 1 });
        break;
      }
      case 'forkbomb': {
        const start = this.flat(9, 2);
        this.objects.push({ type: 'enemy.forkbomb', x: start + 5, y: this.g - 1 });
        break;
      }
      case 'firewall': {
        const start = this.flat(7, 2);
        this.objects.push({
          type: 'hazard.firewall',
          x: start + 3,
          y: 2,
          dir: 'v',
          length: this.g - 2,
          onMs: 1000,
          offMs: 1700,
          offsetMs: randInt(r, 0, 1500),
        });
        break;
      }
      case 'corrupt': {
        const start = this.flat(7, 1);
        this.corrupt.push(start + 3);
        break;
      }
      case 'ghost': {
        const start = this.pit(7);
        this.objects.push({ type: 'platform.ghost', x: start + 1, y: this.g, w: 2 });
        this.objects.push({ type: 'platform.ghost', x: start + 4, y: this.g, w: 2 });
        this.flat(3, 1);
        break;
      }
      case 'terminal': {
        const cost = 2;
        // Make sure the wallet can pay before the terminal (no softlock).
        const owed = this.tokensSpent + cost - this.coinsPlaced;
        const start = this.flat(Math.max(5, owed + 2), Math.max(1, owed));
        const id = `bridge${this.terminals++}`;
        this.objects.push({
          type: 'terminal',
          x: start + 2,
          y: this.g - 1,
          target: id,
          prop: 'solid',
          title: `${id}.sys`,
          code: `${id}.solid = {value};`,
          options: [{ value: false }, { value: true, cost }],
        });
        this.tokensSpent += cost;
        const width = randInt(r, 8, 10);
        const pit = this.pit(width);
        this.objects.push({ type: 'block.toggle', x: pit, y: this.g, w: width, h: 1, id, solid: false });
        this.flat(3);
        break;
      }
    }
  }

  build(seed: number, width: number): LevelDef {
    const map: string[][] = Array.from({ length: SECTOR_HEIGHT }, () => Array<string>(width).fill('.'));
    this.ground.forEach((top, x) => {
      if (top === null || x >= width) return;
      for (let y = top; y < SECTOR_HEIGHT; y++) map[y][x] = '#';
    });
    for (const o of this.oneways) for (let x = o.c0; x <= o.c1; x++) map[o.row][x] = '=';
    for (const s of this.spikes) map[s.row][s.col] = '^';
    for (const c of this.corrupt) {
      const top = this.ground[c] ?? GROUND;
      for (let y = 0; y < top; y++) map[y][c] = 'X';
    }
    return {
      id: `sector-${seed}`,
      world: 0,
      name: `Corrupted Sector ${seed}`,
      theme: THEMES[seed % THEMES.length],
      playerStart: { x: 2, y: GROUND - 1 },
      legend: { ...LEGEND },
      map: map.map((row) => row.join('')),
      objects: this.objects,
      hint: `Sector seed ${seed}. Generated offline: same seed, same level.`,
      hints: SECTOR_HINTS,
      par: Math.round(width * 0.55),
      seed,
      generator: 'procedural',
    };
  }
}

/** One attempt at a procedural level; may (rarely) fail the checks. */
function buildProcedural(seed: number, simple: boolean): LevelDef {
  const rng = mulberry32(seed);
  const b = new Builder(rng);
  const target = simple ? 46 : randInt(rng, 80, 104);
  b.flat(7, 2);
  b.objects.push({
    type: 'dev.comment',
    x: 6,
    y: GROUND - 5,
    text: `sector ${seed}: generated, not designed.\nsame seed = same level.`,
  });
  const menu: Segment[] = simple
    ? ['flat', 'gap', 'flat', 'gap']
    : ['flat', 'gap', 'gap', 'step', 'step', 'oneway', 'spikes', 'walker', 'firewall', 'corrupt', 'terminal', 'ghost', 'forkbomb'];
  let lastKind: Segment = 'flat';
  // Guarantee one terminal, one corrupt wall and one firewall on longer levels.
  const must: Segment[] = simple ? [] : ['terminal', 'corrupt', 'firewall'];
  while (b.col < target - 12) {
    let kind = must.length > 0 && rng() < 0.35 ? must.shift()! : pick(rng, menu);
    if (kind === lastKind && kind !== 'flat') kind = 'flat';
    b.segment(kind);
    lastKind = kind;
    b.maybeCheckpoint();
  }
  for (const kind of must) {
    b.segment(kind);
    b.maybeCheckpoint();
  }
  if (b.g !== GROUND) {
    b.g = GROUND;
    b.flat(3);
  }
  const end = b.flat(9, 2);
  b.objects.push({ type: 'goal', x: end + 6, y: GROUND - 1 });
  return b.build(seed, b.col);
}

/** Last resort: tiny, hand-safe, always valid. */
export function safeSector(seed: number): LevelDef {
  const width = 44;
  const ground = '#'.repeat(14) + '...' + '#'.repeat(10) + '...' + '#'.repeat(width - 30);
  const map = Array.from({ length: SECTOR_HEIGHT }, (_, y) => (y >= GROUND ? ground : '.'.repeat(width)));
  return {
    id: `sector-${seed}`,
    world: 0,
    name: `Corrupted Sector ${seed}`,
    theme: 'boot',
    playerStart: { x: 2, y: GROUND - 1 },
    legend: { ...LEGEND },
    map,
    objects: [
      { type: 'coin', x: 6, y: 14 },
      { type: 'coin', x: 20, y: 14 },
      { type: 'checkpoint', x: 22, y: 14 },
      { type: 'goal', x: 40, y: 14 },
    ],
    hint: `Sector seed ${seed} (safe mode).`,
    hints: SECTOR_HINTS,
    par: 20,
    seed,
    generator: 'procedural',
  };
}

/**
 * Seeded procedural sector. Deterministic and always valid + completable:
 * a failed attempt is retried with the next sub-seed, then simplified, then
 * the safe level is used.
 */
export function generateSector(seed: number): LevelDef {
  for (let attempt = 0; attempt < 6; attempt++) {
    const level = buildProcedural(seed + attempt * 7919, false);
    level.id = `sector-${seed}`;
    level.name = `Corrupted Sector ${seed}`;
    level.seed = seed;
    if (checkSector(level).ok) return level;
  }
  const simple = buildProcedural(seed, true);
  simple.id = `sector-${seed}`;
  simple.seed = seed;
  return checkSector(simple).ok ? simple : safeSector(seed);
}

/* ---------------------------------------------------------- AI path */

export const SECTOR_SCHEMA = `Return ONE JSON object, no prose:
{"name": string (max 24 chars), "theme": "boot"|"heap"|"network"|"recycle"|"kernel",
 "playerStart": {"x": 2, "y": 14},
 "legend": {"#": "solid", "=": "oneway", "^": "spike", "X": "corrupt"},
 "map": string[] (exactly 17 rows, every row the same length, 60-90 chars; '.' is empty),
 "objects": [{"type": string, "x": int, "y": int, ...}],
 "hint": string}
Rules:
- Rows 15 and 16 are the floor ('#'). Pits are columns of '.' in those rows, at most 4 wide unless bridged.
- Patch jumps at most 3 tiles up and 5 tiles across. 'X' columns are corrupt walls (dash through).
- Coordinates are tile (column,row). An object standing on the floor at row 15 has y = 14.
- Allowed types: coin, enemy.walker, enemy.forkbomb, goal, checkpoint, hazard.firewall (x,y,"dir":"v","length",onMs,offMs),
  platform.ghost (x,y = top tile,"w"), dev.comment ("text"),
  terminal ("target","prop":"solid","title","code":"bridge.solid = {value};","options":[{"value":false},{"value":true,"cost":2}]),
  block.toggle (x,y top-left tile,"w","h":1,"id" = the terminal's target,"solid":false).
- Exactly one goal near the right end. 8-20 coins; place at least 2 coins before every terminal per token of cost.
- 1-3 checkpoints. Keep it fair and fun.`;

function normalizeAi(value: unknown, seed: number): unknown {
  if (typeof value !== 'object' || value === null) return value;
  const v = value as Record<string, unknown>;
  return {
    ...v,
    id: `sector-ai-${seed}`,
    world: 0,
    name: `AI: ${typeof v.name === 'string' ? v.name.slice(0, 24) : 'Corrupted Sector'}`,
    theme: THEMES.includes(v.theme as ThemeName) ? v.theme : 'boot',
    legend: { ...LEGEND },
    hints: SECTOR_HINTS,
    par: Array.isArray(v.map) && typeof v.map[0] === 'string' ? Math.round((v.map[0] as string).length * 0.55) : 45,
    seed,
    generator: 'ai',
  };
}

export interface SectorResult {
  level: LevelDef;
  source: 'ai' | 'procedural';
  /** Why the model's level was not used (empty when it was, or not asked). */
  notes: string[];
}

/**
 * Ask the model for a sector (one retry with the validator's errors), then
 * fall back to the seeded generator. Always resolves with a playable level.
 */
export async function createSector(
  seed: number,
  options: { ask?: typeof askJson; timeoutMs?: number; useAi?: boolean } = {},
): Promise<SectorResult> {
  const ask = options.ask ?? askJson;
  const notes: string[] = [];
  if (options.useAi !== false && aiAvailable()) {
    let feedback = '';
    for (let attempt = 0; attempt < 2; attempt++) {
      let lastErrors: string[] = [];
      const level = await ask<LevelDef>(
        `Design a short bonus level "Corrupted Sector" for the platformer Decodify (seed ${seed}).\n${SECTOR_SCHEMA}${feedback}`,
        (value): value is LevelDef => {
          const check = checkSector(normalizeAi(value, seed));
          lastErrors = check.errors;
          return check.ok;
        },
        { temperature: 0.8, timeoutMs: options.timeoutMs ?? 14000, maxTokens: 2500 },
      );
      if (level) return { level: normalizeAi(level, seed) as LevelDef, source: 'ai', notes };
      if (lastErrors.length === 0) {
        notes.push('model unavailable or reply was not JSON');
        break;
      }
      for (const error of lastErrors.slice(0, 4)) if (!notes.includes(error)) notes.push(error);
      feedback = `\nYour previous level was rejected: ${lastErrors.slice(0, 6).join('; ')}. Fix these.`;
    }
  }
  return { level: generateSector(seed), source: 'procedural', notes };
}
