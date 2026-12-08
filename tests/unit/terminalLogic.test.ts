import { describe, expect, it } from 'vitest';
import {
  HackRegistry,
  TerminalState,
  gravityScaleAt,
  parseTerminalConfig,
  renderCode,
  type HackValue,
  type Hackable,
} from '@/systems/terminalLogic';

const spec = {
  type: 'terminal',
  target: 'lift',
  prop: 'speed',
  options: [{ value: 0 }, { value: 90, cost: 3 }, { value: 180, cost: 5, note: 'overclock' }],
};
const config = parseTerminalConfig(spec)!;

/** A hack target that accepts one property and remembers what it was given. */
function target(accepts: string) {
  const seen: HackValue[] = [];
  const hackable: Hackable = {
    applyHack(prop, value) {
      if (prop !== accepts) return false;
      seen.push(value);
      return true;
    },
  };
  return { hackable, seen };
}

describe('parseTerminalConfig', () => {
  it('fills in a title and code line', () => {
    expect(config.title).toBe('lift.sys');
    expect(config.code).toBe('lift.speed = {value};');
    expect(config.options[0].cost).toBe(0);
  });

  it.each([
    ['no target', { ...spec, target: '' }],
    ['no prop', { ...spec, prop: undefined }],
    ['one option', { ...spec, options: [{ value: 1 }] }],
    ['a bad value', { ...spec, options: [{ value: 1 }, { value: Number.NaN }] }],
    ['a bad option', { ...spec, options: [{ value: 1 }, null] }],
  ])('rejects %s', (_name, broken) => {
    expect(parseTerminalConfig(broken)).toBeNull();
  });

  it('renders the code line, quoting strings', () => {
    expect(renderCode(config, 90)).toBe('lift.speed = 90;');
    expect(renderCode(config, 'fast')).toBe('lift.speed = "fast";');
  });
});

describe('TerminalState', () => {
  it('starts on the broken value', () => {
    expect(new TerminalState(config).value).toBe(0);
  });

  it('refuses an option the wallet cannot cover', () => {
    const state = new TerminalState(config);
    expect(state.select(1, 2)).toEqual({ ok: false, reason: 'unaffordable' });
    expect(state.value).toBe(0);
  });

  it('charges once, then switching back and forth is free', () => {
    const state = new TerminalState(config);
    expect(state.select(1, 3)).toEqual({ ok: true, cost: 3, value: 90 });
    expect(state.select(0, 0)).toEqual({ ok: true, cost: 0, value: 0 });
    expect(state.select(1, 0)).toEqual({ ok: true, cost: 0, value: 90 });
  });

  it('rejects the running value and unknown options', () => {
    const state = new TerminalState(config);
    expect(state.select(0, 10)).toEqual({ ok: false, reason: 'current' });
    expect(state.select(9, 10)).toEqual({ ok: false, reason: 'invalid' });
  });
});

describe('HackRegistry', () => {
  it('sends an effect to every target with the id, and only those', () => {
    const registry = new HackRegistry();
    const a = target('enabled');
    const b = target('enabled');
    const other = target('enabled');
    registry.add('gate', a.hackable);
    registry.add('gate', b.hackable);
    registry.add('door', other.hackable);

    expect(registry.apply('gate', 'enabled', false)).toBe(2);
    expect(a.seen).toEqual([false]);
    expect(b.seen).toEqual([false]);
    expect(other.seen).toEqual([]);
  });

  it('counts nothing for an unknown id or property', () => {
    const registry = new HackRegistry();
    registry.add('gate', target('enabled').hackable);
    expect(registry.apply('nope', 'enabled', true)).toBe(0);
    expect(registry.apply('gate', 'speed', 1)).toBe(0);
    registry.clear();
    expect(registry.apply('gate', 'enabled', true)).toBe(0);
  });
});

describe('gravityScaleAt', () => {
  const zone = { left: 0, top: 0, right: 100, bottom: 100, scale: -1 };

  it('applies a zone only inside its rectangle', () => {
    expect(gravityScaleAt([zone], 50, 50)).toBe(-1);
    expect(gravityScaleAt([zone], 100, 50)).toBe(1);
  });

  it('skips zones that are switched off', () => {
    const off = { ...zone, scale: 1 };
    const low = { ...zone, scale: 0.3 };
    expect(gravityScaleAt([off, low], 50, 50)).toBe(0.3);
  });
});
