import { aiAvailable, askJson } from '@/ai/client';
import { renderCode, type HackValue, type TerminalConfig } from '@/systems/terminalLogic';

/**
 * Natural-language Patch Terminal.
 *
 * The player types plain English ("make the bridge solid", "turn off the
 * laser", "lower gravity"). The result is always ONE index into the terminal's
 * own `options` list: the whitelist written in the level JSON. Nothing is
 * evaluated, nothing outside that list can be chosen, and the option's token
 * cost is still paid by the normal commit path.
 *
 * The model maps the text when it is reachable (strict type guard below);
 * otherwise, or when it is unsure, a local keyword/synonym parser does the
 * same job for the phrases players actually type.
 */

export interface CommandMatch {
  /** Index into `config.options`, or null when the text does not fit this terminal. */
  index: number | null;
  /** Short explanation shown under the command line. */
  reason: string;
  source: 'ai' | 'local';
}

/* ------------------------------------------------------- local parser */

const NEGATORS = new Set(['not', 'no', 'dont', 'never', 'non', 'stop', 'un']);

/** Words that say "this value should be true / on / exist". */
const TRUE_WORDS = [
  'solid', 'on', 'enable', 'enabled', 'activate', 'build', 'create', 'restore',
  'fix', 'repair', 'materialize', 'materialise', 'appear', 'show', 'spawn', 'true', 'yes',
  'connect', 'real', 'exist', 'arm', 'close', 'undelete', 'recover', 'solidify', 'place',
  'fire', 'shoot', 'work', 'run', 'running', 'active',
];
/** Words that say "false / off / gone". */
const FALSE_WORDS = [
  'off', 'disable', 'disabled', 'deactivate', 'kill', 'shut', 'shutdown', 'remove', 'delete',
  'destroy', 'break', 'bypass', 'false', 'hide', 'vanish', 'passable', 'disarm', 'open',
  'drop', 'down', 'cut', 'stop', 'nuke', 'erase', 'ghost',
];
const ZERO_WORDS = [
  'stop', 'freeze', 'halt', 'zero', 'none', 'garbage', 'gc', 'free', 'plug', 'pause',
  'disable', 'off', 'kill', 'end', 'collect', 'fix', 'cure', 'cancel', 'nothing',
];
const DOWN_WORDS = [
  'slow', 'slower', 'lower', 'less', 'reduce', 'decrease', 'throttle', 'weaker', 'dim',
  'smaller', 'calm', 'minimize', 'float', 'floaty', 'moon', 'low', 'lighter', 'gentle',
  'soft', 'tone', 'weaken', 'halve',
];
const UP_WORDS = [
  'fast', 'faster', 'more', 'increase', 'raise', 'higher', 'bigger', 'brighter', 'wider',
  'larger', 'stronger', 'boost', 'max', 'maximum', 'expand', 'bright', 'illuminate',
  'lamp', 'see', 'visibility', 'radius', 'up', 'double', 'heavier',
];
const FLIP_WORDS = [
  'flip', 'invert', 'inverted', 'reverse', 'reversed', 'upside', 'negative', 'ceiling',
  'antigravity', 'backwards', 'mirror',
];
const RESET_WORDS = ['reset', 'undo', 'revert', 'default', 'original', 'normal', 'restart'];

/** Which nouns belong to which property, to catch requests aimed at another terminal. */
const PROP_NOUNS: Record<string, string[]> = {
  solid: ['bridge', 'block', 'blocks', 'floor', 'route', 'path', 'road', 'platform', 'file', 'stairs', 'steps', 'way', 'walkway', 'ground', 'trash', 'deleted'],
  enabled: ['laser', 'lasers', 'firewall', 'beam', 'beams', 'wall', 'gate', 'rule', 'rules'],
  speed: ['leak', 'goo', 'memory', 'heap', 'flood', 'slime', 'rate', 'speed', 'platform'],
  gravity: ['gravity', 'physics', 'weight', 'fall', 'falling', 'jump', 'vector', 'zone'],
  radius: ['light', 'lamp', 'dark', 'darkness', 'radius', 'vision', 'torch', 'glow'],
};

function tokens(text: string): string[] {
  return text
    .toLowerCase()
    .replace(/don't|do not/g, 'dont')
    .replace(/anti-gravity/g, 'antigravity')
    .replace(/upside[- ]down/g, 'upside')
    .replace(/turn on|switch on|power on/g, 'on')
    .replace(/turn off|switch off|power off|shut down/g, 'off')
    .replace(/fall up/g, 'flip')
    .replace(/no gravity/g, 'low gravity')
    .replace(/[^a-z0-9.\- ]+/g, ' ')
    .split(/\s+/)
    .map((w) => (/^-?\d/.test(w) ? w : w.replace(/^[.-]+|[.-]+$/g, '')))
    .filter(Boolean);
}

function has(words: string[], bank: string[]): boolean {
  return words.some((w) => bank.includes(w));
}

/** +1 / -1 for each truthy / falsy keyword, flipped after a negator. */
function polarity(words: string[]): number {
  let score = 0;
  let negate = false;
  for (const word of words) {
    if (NEGATORS.has(word) && word !== 'stop') {
      negate = true;
      continue;
    }
    let value = 0;
    if (TRUE_WORDS.includes(word)) value = 1;
    if (FALSE_WORDS.includes(word)) value = -1;
    if (value !== 0) {
      score += negate ? -value : value;
      negate = false;
    }
  }
  return score;
}

function numbersIn(text: string): number[] {
  return (text.match(/-?\d+(?:\.\d+)?/g) ?? []).map(Number).filter(Number.isFinite);
}

function describe(config: TerminalConfig, index: number): string {
  return renderCode(config, config.options[index].value);
}

/**
 * Map plain English to one of the terminal's options with keywords and
 * synonyms. Deterministic, offline, and good enough for common phrasing.
 */
export function parseCommandLocal(text: string, config: TerminalConfig, current: number): CommandMatch {
  const words = tokens(text);
  const options = config.options;
  const values = options.map((o) => o.value);
  const miss = (reason: string): CommandMatch => ({ index: null, reason, source: 'local' });
  const hit = (index: number, why: string): CommandMatch => ({
    index,
    reason: `${why}: ${describe(config, index)}`,
    source: 'local',
  });

  if (words.length === 0) return miss('Type what you want to change.');

  // Aimed at something this terminal does not control?
  const mine = PROP_NOUNS[config.prop] ?? [];
  const mentionsMine = has(words, mine) || words.includes(config.target.toLowerCase());
  const other = Object.entries(PROP_NOUNS).find(
    ([prop, nouns]) => prop !== config.prop && nouns.some((n) => words.includes(n) && !mine.includes(n)),
  );
  if (other && !mentionsMine) {
    return miss(`This terminal edits ${config.target}.${config.prop}, not the ${words.find((w) => other[1].includes(w))}.`);
  }

  // An explicit value: "set gravity to -1", "radius 300".
  for (const n of numbersIn(text)) {
    const index = values.findIndex((v) => typeof v === 'number' && v === n);
    if (index >= 0) return hit(index, 'Exact value');
  }

  if (has(words, RESET_WORDS)) return hit(0, 'Back to the original line');

  const bools = values.map((v) => typeof v === 'boolean');
  if (bools.every(Boolean)) {
    let score = polarity(words);
    // "bridge please" / "build me a route": naming the thing means "make it exist".
    if (score === 0 && config.prop === 'solid' && mentionsMine && !has(words, FALSE_WORDS)) score = 1;
    if (score === 0) return miss('Say whether it should be on/solid or off/gone.');
    const want = score > 0;
    const index = values.findIndex((v) => v === want);
    return index >= 0 ? hit(index, want ? 'Turning it on' : 'Turning it off') : miss('That value is not on this terminal.');
  }

  const nums = values.map((v, i) => ({ v, i })).filter((e): e is { v: number; i: number } => typeof e.v === 'number');
  if (nums.length === values.length) {
    const now = values[current] as number;
    const byValue = [...nums].sort((a, b) => a.v - b.v);

    if (has(words, FLIP_WORDS)) {
      const neg = byValue.find((e) => e.v < 0);
      return neg ? hit(neg.i, 'Flipping it') : miss('This terminal cannot flip anything.');
    }
    if (config.prop !== 'gravity' && has(words, ZERO_WORDS) && !has(words, ['slow', 'slower', 'throttle', 'reduce'])) {
      const zero = byValue.find((e) => e.v === 0);
      if (zero) return hit(zero.i, 'Stopping it');
    }
    const lowGravity = config.prop === 'gravity' && has(words, [...DOWN_WORDS, 'zero', 'none']);
    if (lowGravity) {
      const floaty = byValue.filter((e) => e.v > 0 && e.v < 1);
      if (floaty.length > 0) return hit(floaty[0].i, 'Lowering gravity');
    }
    if (has(words, DOWN_WORDS) && !has(words, ['brighter', 'more', 'bigger', 'wider'])) {
      const lower = byValue.filter((e) => e.v < now && e.v >= 0);
      if (lower.length > 0) return hit(lower[lower.length - 1].i, 'Turning it down');
      if (config.prop === 'gravity') return miss('This terminal can only flip gravity. Try "flip gravity".');
      const anyLower = byValue.filter((e) => e.v < now);
      if (anyLower.length > 0) return hit(anyLower[anyLower.length - 1].i, 'Turning it down');
    }
    if (has(words, UP_WORDS)) {
      const higher = byValue.filter((e) => e.v > now);
      if (higher.length > 0) {
        const max = has(words, ['max', 'maximum', 'double']);
        return hit((max ? higher[higher.length - 1] : higher[0]).i, 'Turning it up');
      }
    }
    if (has(words, ZERO_WORDS)) {
      const zero = byValue.find((e) => e.v === 0);
      if (zero) return hit(zero.i, 'Stopping it');
    }
    return miss('Try "slower", "stop", "faster", "lower gravity" or "flip".');
  }

  // Mixed or string values: match the text of a value or its note.
  const index = options.findIndex(
    (o) => words.includes(String(o.value).toLowerCase()) || (o.note && words.some((w) => o.note!.toLowerCase().includes(w))),
  );
  return index >= 0 ? hit(index, 'Matched') : miss('No option on this terminal matches that.');
}

/* ---------------------------------------------------------- AI mapping */

export interface AiChoice {
  option: number | null;
  reason?: string;
}

/** Strict guard: an integer index inside the list (or null), nothing else. */
export function isAiChoice(value: unknown, optionCount: number): value is AiChoice {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return false;
  const v = value as Record<string, unknown>;
  const keys = Object.keys(v);
  if (!keys.includes('option') || keys.some((k) => k !== 'option' && k !== 'reason')) return false;
  if (v.reason !== undefined && typeof v.reason !== 'string') return false;
  if (v.option === null) return true;
  return (
    typeof v.option === 'number' && Number.isInteger(v.option) && v.option >= 0 && v.option < optionCount
  );
}

export function commandPrompt(text: string, config: TerminalConfig, current: number): string {
  const lines = config.options.map((o, i) => {
    const tag = i === current ? ' (running now)' : '';
    const note = o.note ? ` // ${o.note}` : '';
    return `[${i}] ${renderCode(config, o.value)}${note} (cost ${o.cost} tokens)${tag}`;
  });
  return [
    `Terminal file: ${config.title}. It edits ${config.target}.${config.prop}.`,
    'Allowed options (pick ONE by index, never invent code):',
    ...lines,
    `Player typed: "${text.slice(0, 160)}"`,
    'Return {"option": <index>, "reason": "<6 words>"} for the option that does what the player asked,',
    'or {"option": null, "reason": "<6 words>"} if none of the options does it.',
  ].join('\n');
}

const SYSTEM =
  'You map a player\'s plain-English request to one whitelisted option of an in-game code terminal. You never output code, only the JSON object.';

/**
 * Resolve a typed command. Uses the model when reachable (5 s cap) and the
 * local parser otherwise. Always resolves; never throws.
 */
export async function interpretCommand(
  text: string,
  config: TerminalConfig,
  current: number,
  ask: typeof askJson = askJson,
  timeoutMs = 5000,
): Promise<CommandMatch> {
  const local = parseCommandLocal(text, config, current);
  if (!aiAvailable()) return local;
  const choice = await ask<AiChoice>(
    commandPrompt(text, config, current),
    (value): value is AiChoice => isAiChoice(value, config.options.length),
    { system: SYSTEM, temperature: 0, timeoutMs, maxTokens: 60 },
  );
  if (!choice) return local;
  if (choice.option === null) {
    // The model says "no"; trust a confident local hit, else explain.
    return local.index !== null
      ? local
      : { index: null, reason: choice.reason ?? local.reason, source: 'ai' };
  }
  return {
    index: choice.option,
    reason: `${choice.reason ? `${choice.reason}: ` : ''}${describe(config, choice.option)}`,
    source: 'ai',
  };
}

/** Example phrases for the help line, from the options themselves. */
export function examplePhrase(config: TerminalConfig): string {
  const v: HackValue = config.options[1]?.value ?? config.options[0].value;
  switch (config.prop) {
    case 'solid':
      return v === true ? `make the ${config.target} solid` : `remove the ${config.target}`;
    case 'enabled':
      return v === false ? 'turn off the laser' : 'turn the laser on';
    case 'gravity':
      return typeof v === 'number' && v < 0 ? 'flip gravity' : 'lower gravity';
    case 'speed':
      return 'slow the leak down';
    case 'radius':
      return 'make the light brighter';
    default:
      return `set ${config.prop} to ${String(v)}`;
  }
}
