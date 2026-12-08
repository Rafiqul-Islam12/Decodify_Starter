/**
 * Patch Terminal rules, with no Phaser in sight, so the validator and the unit
 * tests can use them in plain Node.
 *
 * A terminal is pure level data: it names a `target` id and a property, and
 * lists the values the player can "compile" into it. Every entity carrying
 * that id receives the new value.
 *
 *   { "type": "terminal", "x": 8, "y": 14,
 *     "target": "bridge", "prop": "solid",
 *     "options": [ { "value": false }, { "value": true, "cost": 3 } ] }
 *
 * `options[0]` is the broken value the level starts with.
 */

export type HackValue = boolean | number | string;

export interface TerminalOption {
  value: HackValue;
  /** Price in code tokens. Paid once; switching back later is free. */
  cost: number;
  /** Optional comment shown next to the code line. */
  note?: string;
}

export interface TerminalConfig {
  target: string;
  prop: string;
  /** File name shown in the terminal window. */
  title: string;
  /** Code line template; `{value}` is replaced by the chosen value. */
  code: string;
  options: TerminalOption[];
}

function isHackValue(value: unknown): value is HackValue {
  return (
    typeof value === 'boolean' ||
    typeof value === 'string' ||
    (typeof value === 'number' && Number.isFinite(value))
  );
}

/** Read a terminal from untrusted level data. Returns null if it is unusable. */
export function parseTerminalConfig(spec: Record<string, unknown>): TerminalConfig | null {
  const { target, prop, options } = spec;
  if (typeof target !== 'string' || target === '') return null;
  if (typeof prop !== 'string' || prop === '') return null;
  if (!Array.isArray(options)) return null;

  const parsed: TerminalOption[] = [];
  for (const raw of options) {
    if (typeof raw !== 'object' || raw === null) return null;
    const option = raw as Record<string, unknown>;
    if (!isHackValue(option.value)) return null;
    const cost = typeof option.cost === 'number' && option.cost > 0 ? Math.floor(option.cost) : 0;
    parsed.push({
      value: option.value,
      cost,
      note: typeof option.note === 'string' ? option.note : undefined,
    });
  }
  if (parsed.length < 2) return null;

  return {
    target,
    prop,
    title: typeof spec.title === 'string' ? spec.title : `${target}.sys`,
    code: typeof spec.code === 'string' ? spec.code : `${target}.${prop} = {value};`,
    options: parsed,
  };
}

export function renderCode(config: TerminalConfig, value: HackValue): string {
  const text = typeof value === 'string' ? `"${value}"` : String(value);
  return config.code.replace('{value}', text);
}

export type SelectResult =
  | { ok: true; cost: number; value: HackValue }
  | { ok: false; reason: 'invalid' | 'current' | 'unaffordable' };

/** What one terminal remembers: the running value and what has been paid for. */
export class TerminalState {
  current = 0;
  private owned = new Set<number>([0]);

  constructor(readonly config: TerminalConfig) {}

  get value(): HackValue {
    return this.config.options[this.current].value;
  }

  /** Tokens needed to switch to option `index` right now. */
  priceOf(index: number): number {
    const option = this.config.options[index];
    if (!option || this.owned.has(index)) return 0;
    return option.cost;
  }

  /**
   * Try to switch to an option with `tokens` in the wallet. On success the
   * caller must deduct `cost`.
   */
  select(index: number, tokens: number): SelectResult {
    const option = this.config.options[index];
    if (!option) return { ok: false, reason: 'invalid' };
    if (index === this.current) return { ok: false, reason: 'current' };
    const cost = this.priceOf(index);
    if (cost > tokens) return { ok: false, reason: 'unaffordable' };
    this.owned.add(index);
    this.current = index;
    return { ok: true, cost, value: option.value };
  }
}

/** Anything a terminal can rewrite. */
export interface Hackable {
  /** Return false if the property is unknown or the value makes no sense. */
  applyHack(prop: string, value: HackValue): boolean;
}

/** Routes an effect to every entity registered under an id. */
export class HackRegistry {
  private targets = new Map<string, Hackable[]>();

  add(id: string, target: Hackable): void {
    const list = this.targets.get(id);
    if (list) list.push(target);
    else this.targets.set(id, [target]);
  }

  /** Returns how many targets accepted the change. */
  apply(id: string, prop: string, value: HackValue): number {
    let applied = 0;
    for (const target of this.targets.get(id) ?? []) {
      if (target.applyHack(prop, value)) applied += 1;
    }
    return applied;
  }

  clear(): void {
    this.targets.clear();
  }
}

export interface ZoneRect {
  left: number;
  top: number;
  right: number;
  bottom: number;
  /** Gravity multiplier: 1 normal, 0.35 floaty, -1 flipped. */
  scale: number;
}

/** The gravity multiplier at a point; zones that read 1 are inactive. */
export function gravityScaleAt(zones: ZoneRect[], x: number, y: number): number {
  for (const zone of zones) {
    if (zone.scale === 1) continue;
    if (x >= zone.left && x < zone.right && y >= zone.top && y < zone.bottom) return zone.scale;
  }
  return 1;
}
