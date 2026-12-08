import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { aiAvailable, ask, extractJson, probeAi, resetAiStatus } from '@/ai/client';
import {
  AssistState,
  DIRECTOR_LIMITS,
  clampTweak,
  decideTweak,
  isDirectorTweak,
  ruleTweak,
  type DirectorInput,
} from '@/ai/director';
import { Echo, cleanLine, formatTime } from '@/ai/echo';
import { HintLadder, hintText } from '@/ai/hints';
import { CORRUPTOR_BANK, DEATH_CAUSE_BANK, ECHO_BANK, ECHO_EVENTS } from '@/ai/lines';
import { interpretCommand, isAiChoice, parseCommandLocal, examplePhrase } from '@/ai/nlCommand';
import { LinePicker, dailySeed, mulberry32 } from '@/ai/rng';
import { checkSector, createSector, generateSector, safeSector } from '@/ai/sector';
import { COMMIT_PATTERN, acceptSummary, templateSummary, type RunFacts } from '@/ai/summary';
import { bus } from '@/core/EventBus';
import { SECRET_LEVEL, allLevels } from '@/levels/worlds';
import { parseTerminalConfig, type TerminalConfig } from '@/systems/terminalLogic';

/* ------------------------------------------------------------ helpers */

const terminals = new Map<string, TerminalConfig>();
for (const level of [...allLevels(), SECRET_LEVEL]) {
  for (const o of level.objects ?? []) {
    if (o.type === 'terminal') terminals.set(String(o.title), parseTerminalConfig(o)!);
  }
}
const term = (title: string) => {
  const config = terminals.get(title);
  if (!config) throw new Error(`no terminal ${title}`);
  return config;
};
const local = (title: string, text: string) => parseCommandLocal(text, term(title), 0).index;

beforeEach(() => resetAiStatus('offline'));
afterEach(() => resetAiStatus('unknown'));

/* -------------------------------------------------------- type guards */

describe('AI type guards', () => {
  it('terminal choice: only an in-range integer index or null', () => {
    expect(isAiChoice({ option: 1 }, 2)).toBe(true);
    expect(isAiChoice({ option: null, reason: 'nope' }, 2)).toBe(true);
    expect(isAiChoice({ option: 2 }, 2)).toBe(false);
    expect(isAiChoice({ option: -1 }, 2)).toBe(false);
    expect(isAiChoice({ option: 1.5 }, 2)).toBe(false);
    expect(isAiChoice({ option: '1' }, 2)).toBe(false);
    expect(isAiChoice({ option: 1, code: 'gameState.coins = 999' }, 2)).toBe(false);
    expect(isAiChoice([1], 2)).toBe(false);
    expect(isAiChoice(null, 2)).toBe(false);
  });

  it('director tweak: exact shape, then hard clamps', () => {
    const good = { enemySpeed: 0.8, gooSpeed: 1, extraCheckpoint: true, extraTokens: 1 };
    expect(isDirectorTweak(good)).toBe(true);
    expect(isDirectorTweak({ ...good, lives: 99 })).toBe(false);
    expect(isDirectorTweak({ ...good, enemySpeed: '0.8' })).toBe(false);
    expect(isDirectorTweak({ ...good, extraTokens: Number.NaN })).toBe(false);
    const clamped = clampTweak({ enemySpeed: 0, gooSpeed: 5, extraCheckpoint: false, extraTokens: 50 });
    expect(clamped.enemySpeed).toBe(DIRECTOR_LIMITS.minEnemySpeed);
    expect(clamped.gooSpeed).toBe(1);
    expect(clamped.extraTokens).toBe(DIRECTOR_LIMITS.maxTokensPerLevel);
  });

  it('run summary must look like a conventional commit', () => {
    expect(acceptSummary('fix(heap): survived overflow after 7 deaths, 2 rewinds')).not.toBeNull();
    expect(acceptSummary('"feat(net): cleared Network Stack in 00:41.2"')).not.toBeNull();
    expect(acceptSummary('Great run! You did it.')).toBeNull();
    expect(acceptSummary('')).toBeNull();
    expect(acceptSummary(null)).toBeNull();
  });

  it('extracts JSON from chatty or fenced replies', () => {
    expect(extractJson('```json\n{"option": 1}\n```')).toEqual({ option: 1 });
    expect(extractJson('Sure! {"option": 0} hope that helps')).toEqual({ option: 0 });
    expect(extractJson('no json here')).toBeUndefined();
  });

  it('cleans model lines for the ECHO box', () => {
    expect(cleanLine('ECHO: "Nice jump."')).toBe('Nice jump.');
    expect(cleanLine('**bold** move\nsecond line')).toBe('bold move');
    expect(cleanLine('see https://example.com')).toBeNull();
    expect(cleanLine('x')).toBeNull();
    expect(cleanLine('word '.repeat(60))!.length).toBeLessThanOrEqual(111);
  });
});

/* ------------------------------------------------- keyword parser */

describe('plain-English terminal: local keyword parser', () => {
  it('bridges: build / restore / remove', () => {
    expect(local('bridge.sys', 'make the bridge solid')).toBe(1);
    expect(local('bridge.sys', 'build a bridge')).toBe(1);
    expect(local('bridge.sys', 'bridge please')).toBe(1);
    expect(local('restore.sh', 'restore the deleted bridge')).toBe(1);
    expect(local('kernel.bridge', 'fix the bridge')).toBe(1);
    expect(local('bridge.sys', 'remove the bridge')).toBe(0);
    expect(local('routes.tbl', 'build the route over the wall')).toBe(1);
  });

  it('firewall: turn off the laser', () => {
    expect(local('firewall.rules', 'turn off the laser')).toBe(1);
    expect(local('firewall.rules', 'disable the firewall')).toBe(1);
    expect(local('firewall.rules', "don't let the laser fire")).toBe(1);
  });

  it('leak: slow vs stop', () => {
    expect(local('gc.config', 'slow the leak down')).toBe(1);
    expect(local('gc.config', 'throttle the goo')).toBe(1);
    expect(local('gc.config', 'stop the leak')).toBe(2);
    expect(local('gc.config', 'set leak rate to 0')).toBe(2);
  });

  it('gravity: lower, flip, exact', () => {
    expect(local('physics.cfg', 'lower gravity')).toBe(1);
    expect(local('physics.cfg', 'make it floaty')).toBe(1);
    expect(local('vector.cfg', 'flip gravity')).toBe(1);
    expect(local('vector.cfg', 'turn gravity upside down')).toBe(1);
    expect(local('vector.cfg', 'set gravity to -1')).toBe(1);
    expect(local('vector.cfg', 'lower gravity')).toBeNull();
  });

  it('light: brighter', () => {
    expect(local('lamp.cfg', 'make the light brighter')).toBe(1);
    expect(local('lamp.cfg', 'more light please')).toBe(1);
  });

  it('refuses requests aimed at another terminal, and gibberish', () => {
    expect(local('bridge.sys', 'turn off the laser')).toBeNull();
    expect(local('firewall.rules', 'lower gravity')).toBeNull();
    expect(local('gc.config', 'asdf qwerty')).toBeNull();
    expect(local('bridge.sys', '')).toBeNull();
  });

  it('resets to the original line', () => {
    expect(parseCommandLocal('reset it', term('bridge.sys'), 1).index).toBe(0);
  });

  it('has an example phrase that its own parser understands', () => {
    for (const [title, config] of terminals) {
      const index = parseCommandLocal(examplePhrase(config), config, 0).index;
      expect(index, title).not.toBeNull();
    }
  });
});

describe('plain-English terminal: AI path', () => {
  it('uses the model when it answers with a valid index', async () => {
    resetAiStatus('online');
    const ask = (async () => ({ option: 1, reason: 'build it' })) as never;
    const match = await interpretCommand('please make a way across', term('bridge.sys'), 0, ask);
    expect(match).toMatchObject({ index: 1, source: 'ai' });
  });

  it('falls back to the local parser when the model fails', async () => {
    resetAiStatus('online');
    const ask = (async () => null) as never;
    const match = await interpretCommand('turn off the laser', term('firewall.rules'), 0, ask);
    expect(match).toMatchObject({ index: 1, source: 'local' });
  });

  it('never asks the model while offline', async () => {
    let asked = false;
    const ask = (async () => {
      asked = true;
      return { option: 0 };
    }) as never;
    const match = await interpretCommand('stop the leak', term('gc.config'), 0, ask);
    expect(asked).toBe(false);
    expect(match.index).toBe(2);
    expect(aiAvailable()).toBe(false);
  });
});

/* ------------------------------------------------- level generator */

describe('Corrupted Sector generator', () => {
  it('is deterministic per seed and shows the seed', () => {
    const a = generateSector(20261208);
    const b = generateSector(20261208);
    expect(a).toEqual(b);
    expect(a.seed).toBe(20261208);
    expect(a.name).toContain('20261208');
    expect(generateSector(20261209).map).not.toEqual(a.map);
  });

  it('always returns a valid, completable level (200 seeds)', () => {
    const rng = mulberry32(42);
    for (let i = 0; i < 200; i++) {
      const seed = Math.floor(rng() * 1e8);
      const level = generateSector(seed);
      const check = checkSector(level);
      expect(check.errors, `seed ${seed}`).toEqual([]);
      expect(level.objects?.some((o) => o.type === 'goal')).toBe(true);
    }
  });

  it('the safe fallback level passes the same checks', () => {
    expect(checkSector(safeSector(1)).ok).toBe(true);
  });

  it('rejects a broken AI level and falls back to procedural', async () => {
    resetAiStatus('online');
    let calls = 0;
    const ask = (async (_prompt: string, guard: (v: unknown) => boolean) => {
      calls += 1;
      const broken = { map: ['###', '##'], objects: [{ type: 'eval', x: 0, y: 0 }] };
      return guard(broken) ? broken : null;
    }) as never;
    const result = await createSector(7, { ask });
    expect(result.source).toBe('procedural');
    expect(calls).toBe(2); // one retry with the validator's errors
    expect(checkSector(result.level).ok).toBe(true);
  });

  it('accepts a valid AI level (normalised id, legend, generator tag)', async () => {
    resetAiStatus('online');
    const candidate = { ...generateSector(99), name: 'Model Made', objects: generateSector(99).objects };
    const ask = (async (_prompt: string, guard: (v: unknown) => boolean) =>
      guard(candidate) ? candidate : null) as never;
    const result = await createSector(5, { ask });
    expect(result.source).toBe('ai');
    expect(result.level.id).toBe('sector-ai-5');
    expect(result.level.generator).toBe('ai');
  });

  it('daily seed is YYYYMMDD', () => {
    expect(dailySeed(new Date(2026, 11, 8))).toBe(20261208);
  });
});

/* ------------------------------------------------- fallback selection */

describe('offline fallback lines', () => {
  it('has 8+ handwritten lines for every ECHO event and the boss', () => {
    for (const event of ECHO_EVENTS) expect(ECHO_BANK[event].length, event).toBeGreaterThanOrEqual(8);
    expect(CORRUPTOR_BANK.length).toBeGreaterThanOrEqual(8);
    for (const lines of Object.values(DEATH_CAUSE_BANK)) expect(lines.length).toBeGreaterThanOrEqual(3);
  });

  it('never repeats the previous line for the same event', () => {
    const picker = new LinePicker(mulberry32(3));
    let previous = '';
    for (let i = 0; i < 500; i++) {
      const line = picker.pick('death', ECHO_BANK.death);
      expect(line).not.toBe(previous);
      previous = line;
    }
  });

  it('ECHO answers every event offline, from the bank, without calling the model', () => {
    let calls = 0;
    const echo = new Echo(async () => {
      calls += 1;
      return ['should not be used'];
    }, mulberry32(1), (() => {
      let t = 0;
      return () => (t += 10_000);
    })());
    const said: string[] = [];
    const off = bus.on('echo:say', ({ text, source }) => {
      said.push(text);
      expect(source).not.toBe('ai');
    });
    for (const event of ECHO_EVENTS) echo.event(event, { cause: 'goo', area: 'x1' });
    off();
    expect(calls).toBe(0);
    expect(said).toHaveLength(ECHO_EVENTS.length);
    expect(said.every((line) => line.length > 0 && !line.includes('{'))).toBe(true);
  });

  it('formats times as mm:ss.s', () => {
    expect(formatTime(83_400)).toBe('01:23.4');
    expect(formatTime(0)).toBe('00:00.0');
  });

  it('template summaries always look like commits', () => {
    const facts: RunFacts = {
      outcome: 'complete',
      levelName: 'Memory Heap',
      theme: 'heap',
      timeText: '00:42.0',
      deaths: 7,
      rewinds: 2,
      tokensSpent: 3,
      terminals: 1,
    };
    for (const outcome of ['complete', 'gameover'] as const) {
      for (const deaths of [0, 7]) {
        for (let i = 0; i < 10; i++) {
          expect(templateSummary({ ...facts, outcome, deaths })).toMatch(COMMIT_PATTERN);
        }
      }
    }
  });
});

/* ----------------------------------------------- hints and director */

describe('adaptive hints', () => {
  it('escalates nudge -> clue -> solution on repeated deaths in one area', () => {
    const ladder = new HintLadder(() => 0);
    const shown = Array.from({ length: 9 }, () => ladder.onDeath('x4'));
    expect(shown.filter(Boolean)).toEqual([1, 2, 3]);
    expect(shown.indexOf(1)).toBe(2); // third death
  });

  it('deaths spread over areas do not trigger hints', () => {
    const ladder = new HintLadder(() => 0);
    expect(['a', 'b', 'c', 'a', 'b', 'c'].map((a) => ladder.onDeath(a)).filter(Boolean)).toEqual([]);
  });

  it('idle hints are spaced out; H always answers', () => {
    let t = 0;
    const ladder = new HintLadder(() => t);
    expect(ladder.onIdle()).toBe(1);
    t += 5000;
    expect(ladder.onIdle()).toBeNull();
    t += 30_000;
    expect(ladder.onIdle()).toBe(2);
    expect(ladder.onRequest()).toBe(3);
    expect(ladder.onRequest()).toBe(3);
  });

  it('uses the authored hints, with a default for levels without them', () => {
    expect(hintText(['a', 'b', 'c'], 2)).toBe('b');
    expect(hintText(undefined, 1).length).toBeGreaterThan(10);
  });
});

describe('Glitch Director', () => {
  const base: DirectorInput = {
    cause: 'pit',
    deathsHere: 3,
    tokens: 5,
    tokensNeeded: 0,
    checkpointNearby: false,
    hasEnemies: true,
    hasGoo: false,
  };

  it('rules: one targeted change per cause', () => {
    expect(ruleTweak({ ...base, cause: 'goo', hasGoo: true }).gooSpeed).toBeLessThan(1);
    expect(ruleTweak({ ...base, cause: 'enemy' }).enemySpeed).toBeLessThan(1);
    expect(ruleTweak(base).extraCheckpoint).toBe(true);
    expect(ruleTweak({ ...base, tokens: 0, tokensNeeded: 3 }).extraTokens).toBe(3);
  });

  it('offline decisions come from the rules', async () => {
    const { source, tweak } = await decideTweak(base);
    expect(source).toBe('rules');
    expect(tweak.extraCheckpoint).toBe(true);
  });

  it('a model reply is clamped and checked against the facts', async () => {
    resetAiStatus('online');
    const ask = (async (_p: string, guard: (v: unknown) => boolean) => {
      const reply = { enemySpeed: 0.1, gooSpeed: 0.1, extraCheckpoint: false, extraTokens: 3 };
      return guard(reply) ? reply : null;
    }) as never;
    const { source, tweak } = await decideTweak(base, ask);
    expect(source).toBe('ai');
    expect(tweak.enemySpeed).toBe(DIRECTOR_LIMITS.minEnemySpeed);
    expect(tweak.gooSpeed).toBe(1); // no goo in this level
    expect(tweak.extraTokens).toBe(0); // already enough tokens
  });

  it('never trivialises: floors and caps hold across many interventions', () => {
    const state = new AssistState();
    state.forLevel('1-2');
    for (let i = 0; i < 10; i++) {
      state.apply({ enemySpeed: 0.6, gooSpeed: 0.6, extraCheckpoint: true, extraTokens: 3 });
    }
    expect(state.enemyScale).toBe(DIRECTOR_LIMITS.minEnemySpeed);
    expect(state.gooScale).toBe(DIRECTOR_LIMITS.minGooSpeed);
    expect(state.tokensGranted).toBe(DIRECTOR_LIMITS.maxTokensPerLevel);
  });

  it('steps in after 3 deaths in an area, at most twice per area', () => {
    const state = new AssistState();
    state.forLevel('1-3');
    expect(state.due('x5', 2)).toBe(false);
    expect(state.due('x5', 3)).toBe(true);
    state.mark('x5', 3);
    expect(state.due('x5', 4)).toBe(false);
    expect(state.due('x5', 6)).toBe(true);
    state.mark('x5', 6);
    expect(state.due('x5', 20)).toBe(false);
  });
});

describe('client without a configured gateway', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    resetAiStatus();
  });

  it('never touches the network and reports offline', async () => {
    const fetchSpy = vi.fn();
    vi.stubGlobal('fetch', fetchSpy);
    resetAiStatus('unknown', false);
    expect(aiAvailable()).toBe(false);
    expect(await ask('hello')).toBeNull();
    expect(await probeAi()).toBe('offline');
    expect(fetchSpy).not.toHaveBeenCalled();
  });
});
