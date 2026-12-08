import { EMPTY_CHARS, TILE_KINDS, kindForChar } from '../data/legend';
import { EXPLOITS } from '../systems/exploits';
import { parseTerminalConfig } from '../systems/terminalLogic';
import type { LevelDef, SpawnSpec, TileKind } from '../types';

export interface ValidationResult {
  errors: string[];
  warnings: string[];
}

const MAX_SIZE = 400;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

/**
 * Structural validation for a level, shared by the CLI (`npm run validate`)
 * and the unit tests.
 *
 * The goal is to catch the mistakes that actually happen when authoring maps:
 * ragged rows, an unknown legend character, a spawn inside a wall, or a level
 * with no goal.
 */
export function validateLevel(raw: unknown, source = '<level>'): ValidationResult {
  const errors: string[] = [];
  const warnings: string[] = [];
  const fail = (message: string) => errors.push(`${source}: ${message}`);
  const warn = (message: string) => warnings.push(`${source}: ${message}`);

  if (!isRecord(raw)) {
    fail('level must be an object');
    return { errors, warnings };
  }

  const level = raw as Partial<LevelDef>;

  if (typeof level.id !== 'string' || level.id.trim() === '') {
    fail('`id` must be a non-empty string');
  }
  if (typeof level.name !== 'string' || level.name.trim() === '') {
    fail('`name` must be a non-empty string');
  }
  if (!isFiniteNumber(level.world)) {
    fail('`world` must be a number');
  }
  if (level.tileSize !== undefined && (!isFiniteNumber(level.tileSize) || level.tileSize <= 0)) {
    fail('`tileSize` must be a positive number when provided');
  }

  // ---- map -------------------------------------------------------------
  if (!Array.isArray(level.map) || level.map.length === 0) {
    fail('`map` must be a non-empty array of strings');
    return { errors, warnings };
  }

  const rows = level.map;
  if (rows.some((row) => typeof row !== 'string')) {
    fail('every entry in `map` must be a string');
    return { errors, warnings };
  }

  const width = rows[0].length;
  const height = rows.length;
  if (width === 0) fail('`map` rows must not be empty');
  if (width > MAX_SIZE || height > MAX_SIZE) fail(`\`map\` is too large (max ${MAX_SIZE})`);
  rows.forEach((row, y) => {
    if (row.length !== width) {
      fail(`map row ${y} is ${row.length} chars, expected ${width} (all rows must match)`);
    }
  });

  // ---- legend ----------------------------------------------------------
  if (!isRecord(level.legend)) {
    fail('`legend` must be an object mapping characters to tile kinds');
  } else {
    for (const [char, kind] of Object.entries(level.legend)) {
      if (char.length !== 1) fail(`legend key "${char}" must be a single character`);
      if (!TILE_KINDS.includes(kind as TileKind)) {
        fail(`legend "${char}" has unknown tile kind "${String(kind)}"`);
      }
    }
  }

  if (level.par !== undefined && (!isFiniteNumber(level.par) || level.par <= 0 || level.par > 600)) {
    fail('`par` must be a number of seconds between 1 and 600');
  }

  if (!isRecord(level.legend) || !isRecord(level.playerStart)) {
    return { errors, warnings };
  }

  // ---- unknown characters in the map -----------------------------------
  const allowed = new Set([...EMPTY_CHARS, ...Object.keys(level.legend)]);
  const unknown = new Set<string>();
  for (const row of rows) {
    for (const char of row) {
      if (!allowed.has(char)) unknown.add(char);
    }
  }
  unknown.forEach((char) => fail(`map uses "${char}" but the legend does not define it`));

  // ---- spawn -----------------------------------------------------------
  const start = level.playerStart as { x: number; y: number };
  if (!isFiniteNumber(start.x) || !isFiniteNumber(start.y)) {
    fail('`playerStart.x/y` must be numbers');
  } else if (start.x < 0 || start.y < 0 || start.x >= width || start.y >= height) {
    fail('`playerStart` is outside the map');
  } else {
    const startChar = rows[Math.floor(start.y)]?.[Math.floor(start.x)] ?? '.';
    const startKind = kindForChar(level as LevelDef, startChar);
    if (startKind === 'solid') {
      fail('`playerStart` is inside a solid tile');
    } else if (startKind === 'corrupt') {
      fail('`playerStart` is inside a corrupt tile (corrupt is solid unless dashing)');
    }
  }

  // ---- objects ---------------------------------------------------------
  const objects = level.objects ?? [];
  if (!Array.isArray(objects)) {
    fail('`objects` must be an array when provided');
  } else {
    const goals: SpawnSpec[] = [];
    objects.forEach((object, index) => {
      if (!isRecord(object)) {
        fail(`objects[${index}] must be an object`);
        return;
      }
      if (typeof object.type !== 'string' || object.type.trim() === '') {
        fail(`objects[${index}] needs a string \`type\``);
        return;
      }
      if (!isFiniteNumber(object.x) || !isFiniteNumber(object.y)) {
        fail(`objects[${index}] (${object.type}) needs numeric \`x\` and \`y\``);
        return;
      }
      if (object.x < 0 || object.y < 0 || object.x >= width || object.y >= height) {
        warn(`objects[${index}] (${object.type}) is outside the map`);
      }
      if (object.type === 'goal') goals.push(object as SpawnSpec);
      if (object.type === 'cmd.fragment') {
        const exploit = EXPLOITS.find((e) => e.id === object.command);
        if (!exploit?.parts[Number(object.part)]) {
          fail(`objects[${index}] (cmd.fragment) needs a known \`command\` and \`part\``);
        }
      }
      if (object.type === 'terminal') {
        const config = parseTerminalConfig(object);
        if (!config) {
          fail(`objects[${index}] (terminal) needs \`target\`, \`prop\` and at least two \`options\``);
        } else if (!objects.some((other) => isRecord(other) && other.id === config.target)) {
          fail(`objects[${index}] (terminal) targets "${config.target}" but no object has that \`id\``);
        }
      }
    });

    if (goals.length === 0) {
      fail('level has no `goal` object — it can never be completed');
    } else if (goals.length > 1) {
      warn(`level has ${goals.length} goals; only the first one matters`);
    }
  }

  return { errors, warnings };
}

/** Throws if a level is invalid. Convenient at runtime and in tests. */
export function assertValidLevel(raw: unknown, source = '<level>'): void {
  const { errors } = validateLevel(raw, source);
  if (errors.length > 0) {
    throw new Error(`Invalid level:\n${errors.join('\n')}`);
  }
}
