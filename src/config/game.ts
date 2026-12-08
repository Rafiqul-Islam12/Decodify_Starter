/** Global game configuration. Change these and the whole game follows. */

export const GAME = {
  /** Internal render resolution. The canvas is scaled to fit the window. */
  WIDTH: 960,
  HEIGHT: 540,
  /** Size of one tile, in pixels. */
  TILE_SIZE: 32,
  /** Physics steps per second. */
  FPS: 60,
  FONT: '"Trebuchet MS", system-ui, sans-serif',
  MONO: 'ui-monospace, "Cascadia Mono", Menlo, monospace',
} as const;

/**
 * Height of the HUD bar at the top of the screen, px. The HUD keeps its
 * stats inside it, and overlays (like the tuning panel) dock below it.
 */
export const HUD_BAR_HEIGHT = 54;

/** Draw order. Higher numbers render on top. */
export const DEPTH = {
  background: -100,
  hills: -50,
  clouds: -40,
  tiles: 0,
  oneway: 1,
  hazards: 5,
  items: 10,
  platforms: 15,
  enemies: 20,
  npcs: 25,
  player: 30,
  effects: 40,
  hud: 100,
  overlay: 200,
} as const;

export const SCENES = {
  BOOT: 'Boot',
  PRELOAD: 'Preload',
  TITLE: 'Title',
  LEVEL_SELECT: 'LevelSelect',
  GAME: 'Game',
  HUD: 'Hud',
  PAUSE: 'Pause',
  RESULT: 'Result',
  /** Patch Terminal overlay (the game is paused under it). */
  TERMINAL: 'Terminal',
  /** Screen-space overlay (vignette + CRT scanlines), always on top. */
  FX: 'Fx',
  /** Corrupted Sector generator screen (AI level or seeded fallback). */
  SECTOR: 'Sector',
  /** "SYSTEM RESTORED" ending and credits. */
  ENDING: 'Ending',
} as const;

export const SAVE_KEY = 'decodify.save.v1';
export const TUNING_KEY = 'decodify.tuning.v1';
