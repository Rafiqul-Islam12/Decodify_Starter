/**
 * Shared, framework-free types.
 *
 * Everything here is data only. Nothing in this file imports Phaser, which is
 * why the level validator and the unit tests can use it in plain Node.
 */

/** The kinds of tile the level loader understands. */
export type TileKind = 'solid' | 'oneway' | 'spike' | 'spring' | 'corrupt';

/** A point in **tile** units (fractional values are allowed). */
export interface TilePoint {
  x: number;
  y: number;
}

/**
 * One thing to place in a level. `type` is looked up in the entity registry,
 * so participants add new object types without touching the loader.
 */
export interface SpawnSpec {
  type: string;
  x: number;
  y: number;
  [key: string]: unknown;
}

/**
 * A level is plain JSON: a rectangular ASCII map plus a list of objects.
 * See docs/LEVEL_FORMAT.md for a guided tour.
 */
export interface LevelDef {
  id: string;
  world: number;
  name: string;
  /** Visual theme. Defaults to `boot`. */
  theme?: ThemeName;
  /** Optional override; defaults to GAME.TILE_SIZE (32). */
  tileSize?: number;
  /** Where the player appears, in tile units. */
  playerStart: TilePoint;
  /** Maps single characters in `map` to a tile kind. Unlisted chars are empty. */
  legend: Record<string, TileKind>;
  /** Equal-length rows of characters. */
  map: string[];
  /** Enemies, coins, NPCs, the goal, platforms… */
  objects?: SpawnSpec[];
  /** Short line shown when the level starts. */
  hint?: string;
  /** Three escalating tips for ECHO: nudge, clue, solution. */
  hints?: [string, string, string];
  /** Headline shown instead of the usual one when this level is cleared. */
  finale?: string;
  /** Par time in seconds for the S/A/B rank. */
  par?: number;
  /** Shown on screen for generated levels (Corrupted Sector). */
  seed?: number;
  /** Where a generated level came from. */
  generator?: 'ai' | 'procedural';
}

/** What killed Patch: ECHO, hints and the Glitch Director all care. */
export type DeathCause = 'pit' | 'spike' | 'laser' | 'goo' | 'enemy' | 'hazard';

/** Who is talking in the ECHO box. */
export type Speaker = 'ECHO' | 'CORRUPTOR';

/** Where an AI-flavoured line came from. */
export type LineSource = 'ai' | 'cache' | 'bank';

export type AiStatus = 'unknown' | 'online' | 'offline';

/** One theme per corrupted system layer Patch repairs. */
export type ThemeName = 'boot' | 'heap' | 'network' | 'recycle' | 'kernel';

/** Neon-terminal palette for one layer. */
export interface Theme {
  /** Screen background. */
  sky: number;
  /** Far parallax grid lines. */
  grid: number;
  /** Mid parallax circuit traces. */
  circuit: number;
  /** Floating data bits and trace nodes. */
  data: number;
  /** Neon accent used for glows. */
  accent: number;
  /** Tint applied to solid/one-way tiles. */
  tile: number;
}

/**
 * Named sound effects. Gameplay code only *asks* for a sound through the bus
 * (`bus.emit('sfx', { name: 'coin' })`); the synth decides how it sounds, and
 * a missing or muted audio device simply means silence.
 */
export type SfxName =
  | 'jump'
  | 'land'
  | 'dash'
  | 'rewind'
  | 'coin'
  | 'stomp'
  | 'hurt'
  | 'death'
  | 'checkpoint'
  | 'terminal'
  | 'spring'
  | 'complete'
  | 'denied';

/** Payloads for the global event bus. Add your own events here. */
export interface GameEvents {
  sfx: { name: SfxName };
  'checkpoint:activated': { x: number; y: number };
  'rewind:changed': { charges: number };
  'dash:changed': { ready: boolean };
  'coins:changed': { coins: number };
  'lives:changed': { lives: number };
  'score:changed': { score: number };
  'level:started': {
    levelId: string;
    name: string;
    hint?: string;
    lives: number;
    coins: number;
    score: number;
  };
  'level:complete': { levelId: string; coins: number; score: number; lives: number };
  'game:over': { levelId: string; coins: number; score: number };
  toast: { text: string };
  /** A line for the HUD's ECHO box (typewriter). */
  'echo:say': { speaker: Speaker; text: string; source: LineSource; priority?: boolean };
  'ai:status': { status: AiStatus };
  'player:died': { cause: DeathCause; x: number; y: number; area: string };
  'player:hurt': { x: number; y: number };
  'terminal:solved': { title: string; code: string; cost: number; viaText: boolean };
  'fragment:found': { word: string; complete: boolean };
  'checkpoint:reached': { x: number; y: number; area: string };
  'player:idle': { nearTerminal: boolean; area: string };
  'hint:request': { manual: boolean };
  'director:applied': { summary: string };
  'settings:changed': { key: string };
  /** The level name left the HUD to become a platform. */
  'hud:title-drop': { levelId: string };
  'tuning:changed': { key: string; value: number };
}

/** Result handed to the ResultScene. */
export interface RunResult {
  outcome: 'complete' | 'gameover';
  levelId: string;
  coins: number;
  score: number;
  lives: number;
  /** Time of the finishing attempt, ms. */
  timeMs?: number;
  deaths?: number;
  rewinds?: number;
  tokensSpent?: number;
  terminals?: number;
  /** Assist mode was on at some point: no rank, no best time. */
  assisted?: boolean;
}
