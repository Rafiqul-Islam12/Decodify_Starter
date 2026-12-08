import { parseTerminalConfig } from './terminalLogic';
import type { LevelDef, SpawnSpec } from '../types';

/**
 * No token softlocks: before each terminal, the tokens a player can simply
 * walk into must pay for every option of that terminal and of all earlier
 * ones, so even buying everything never leaves them short.
 *
 * Wide levels are read left to right, tall levels bottom to top. Pure, shared
 * by the unit tests and the Corrupted Sector generator.
 */
export interface TokenBudget {
  terminal: string;
  needed: number;
  available: number;
}

export function tokenBudgets(level: LevelDef): TokenBudget[] {
  const objects: SpawnSpec[] = level.objects ?? [];
  const tall = level.map.length > level.map[0].length;
  const progress = (o: SpawnSpec) => (tall ? -o.y : o.x);

  const terminals = objects
    .filter((o) => o.type === 'terminal')
    .sort((a, b) => progress(a) - progress(b));
  const hackedZones = objects.filter(
    (o) => o.type === 'zone.gravity' && terminals.some((t) => t.target === o.id),
  );

  const onGround = (o: SpawnSpec) => '#='.includes(level.map[o.y + 1]?.[o.x] ?? '.');
  const inZone = (o: SpawnSpec) =>
    hackedZones.some(
      (z) => o.x >= z.x && o.x < z.x + Number(z.w) && o.y >= z.y && o.y < z.y + Number(z.h),
    );
  const tokens = objects.filter((o) => o.type === 'coin' && onGround(o) && !inZone(o));

  let needed = 0;
  return terminals.map((terminal) => {
    needed += parseTerminalConfig(terminal)?.options.reduce((sum, o) => sum + o.cost, 0) ?? 0;
    const available = tokens.filter((t) => progress(t) < progress(terminal)).length;
    return { terminal: String(terminal.title), needed, available };
  });
}

/** The terminals a player could reach without enough tokens. Empty = no softlock. */
export function tokenShortfalls(level: LevelDef): TokenBudget[] {
  return tokenBudgets(level).filter((b) => b.available < b.needed);
}
