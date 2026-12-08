import type { LevelDef, TileKind } from '../types';

/** Characters that mean "nothing here" and never need a legend entry. */
export const EMPTY_CHARS = new Set(['.', ' ', '_']);

export const TILE_KINDS: TileKind[] = ['solid', 'oneway', 'spike', 'spring', 'corrupt'];

/** Resolve one map character to a tile kind, or null for empty. */
export function kindForChar(level: LevelDef, char: string): TileKind | null {
  if (EMPTY_CHARS.has(char)) return null;
  return level.legend[char] ?? null;
}

/** The width of a level in tiles (assumes a valid, rectangular map). */
export function levelWidth(level: LevelDef): number {
  return level.map[0]?.length ?? 0;
}

/** The height of a level in tiles. */
export function levelHeight(level: LevelDef): number {
  return level.map.length;
}
