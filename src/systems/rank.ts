/**
 * Result screen rank. Pure so it can be tested.
 *   S: at or under par with no deaths
 *   A: within 1.5x par and at most 2 deaths
 *   B: finished
 */
export type Rank = 'S' | 'A' | 'B';

export function rankFor(timeMs: number, deaths: number, par?: number): Rank {
  const parMs = (par ?? 60) * 1000;
  if (timeMs <= parMs && deaths === 0) return 'S';
  if (timeMs <= parMs * 1.5 && deaths <= 2) return 'A';
  return 'B';
}
