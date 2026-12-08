import { aiAvailable, aiStatus, askLines } from '@/ai/client';
import {
  CORRUPTOR_BANK,
  DEATH_CAUSE_BANK,
  ECHO_BANK,
  ECHO_EVENTS,
  type EchoEvent,
} from '@/ai/lines';
import { LinePicker, fillTemplate } from '@/ai/rng';
import { bus } from '@/core/EventBus';
import { getLevel } from '@/levels/worlds';
import { gameState } from '@/systems/GameState';
import type { DeathCause, LineSource, Speaker } from '@/types';

/**
 * ECHO: the sarcastic-but-helpful system process that comments on the run.
 *
 * Every event shows a line. When the gateway is reachable and the rate limit
 * allows (one model call per 8 s), ECHO asks the model with a compact context
 * JSON and waits a short moment; otherwise, or if the model is slow, wrong or
 * offline, it uses the handwritten bank (lines.ts) or lines the model wrote
 * earlier (the "offline cache"). Nothing here blocks the game loop: callers
 * fire and forget, and the HUD shows whatever arrives.
 */

export const AI_MIN_INTERVAL_MS = 8000;
/** How long an event waits for the model before falling back. */
export const AI_WAIT_MS = 3500;
/** Ordinary lines closer together than this are dropped (priority lines are not). */
const DISPLAY_GAP_MS = 3200;
const CACHE_KEY = 'decodify.echo-cache.v1';
const CACHE_PER_EVENT = 16;

const PERSONA = [
  'You are ECHO, a sarcastic but genuinely helpful system process inside a corrupted computer.',
  'You talk to Patch, a tiny debugger robot the player controls in the platformer "Decodify".',
  'Write ONE line, at most 14 words, witty and in character. Programmer jokes welcome.',
  'If the context has a cause of death or a puzzle, make the line quietly useful.',
  'No quotes, no emojis, no hashtags, no markdown, no speaker label.',
].join(' ');

export interface EchoContext {
  cause?: DeathCause;
  area?: string;
  extra?: Record<string, string | number | boolean>;
}

type LinesFn = (prompt: string, options: { system: string; timeoutMs: number; maxTokens: number; temperature: number }) => Promise<string[] | null>;

/** Make a model line safe to show: one short sentence, no markup. */
export function cleanLine(raw: string, maxLength = 110): string | null {
  const first = raw.split(/\r?\n/).find((line) => line.trim() !== '') ?? '';
  let line = first
    .replace(/^\s*(echo|the corruptor|corruptor|patch)\s*[:>-]\s*/i, '')
    .replace(/[*_`#]/g, '')
    .replace(/^["'“”‘’]+|["'“”‘’]+$/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  if (line.length < 4 || /https?:|[{}<>]/.test(line)) return null;
  if (line.length > maxLength) {
    const cut = line.slice(0, maxLength);
    line = `${cut.slice(0, Math.max(cut.lastIndexOf(' '), 40)).trim()}…`;
  }
  return line;
}

function loadCache(): Record<string, string[]> {
  try {
    if (typeof localStorage === 'undefined') return {};
    const raw = JSON.parse(localStorage.getItem(CACHE_KEY) ?? '{}') as Record<string, unknown>;
    const out: Record<string, string[]> = {};
    for (const [key, value] of Object.entries(raw)) {
      if (Array.isArray(value)) out[key] = value.filter((v): v is string => typeof v === 'string');
    }
    return out;
  } catch {
    return {};
  }
}

export class Echo {
  private picker: LinePicker;
  private cache: Record<string, string[]> = loadCache();
  private lastAiCall = -Infinity;
  private lastShown = -Infinity;
  /** Bumped on every level start, so stale replies are dropped. */
  private epoch = 0;
  private corruptorLines: string[] = [];
  private corruptorEpoch = -1;

  constructor(
    private linesFn: LinesFn = askLines,
    rng: () => number = Math.random,
    private clock: () => number = () => Date.now(),
  ) {
    this.picker = new LinePicker(rng);
  }

  /** A new level (or a restart): replies to older events are ignored. */
  newEpoch(): void {
    this.epoch += 1;
  }

  /** The values `{placeholders}` in bank lines are filled with. */
  values(): Record<string, string | number> {
    const level = getLevel(gameState.currentLevelId);
    return {
      level: level?.name ?? 'this layer',
      deaths: gameState.stats.deaths,
      bugs: gameState.runDeaths,
      time: formatTime(gameState.attemptMs),
      tokens: gameState.coins,
    };
  }

  /** Compact JSON the model sees. Small on purpose: fast and cheap. */
  context(event: string, ctx: EchoContext = {}): string {
    const level = getLevel(gameState.currentLevelId);
    return JSON.stringify({
      event,
      level: level?.name,
      layer: level?.theme ?? 'boot',
      cause: ctx.cause,
      area: ctx.area,
      deathsHere: gameState.stats.deaths,
      runDeaths: gameState.runDeaths,
      time: formatTime(gameState.attemptMs),
      tokens: gameState.coins,
      rewindsLeft: gameState.rewinds,
      ...ctx.extra,
    });
  }

  /** The offline line for an event: cached model lines mixed with the bank. */
  fallback(event: EchoEvent, ctx: EchoContext = {}): { text: string; source: LineSource } {
    const bank: string[] = [...ECHO_BANK[event]];
    if (event === 'death' && ctx.cause) bank.push(...(DEATH_CAUSE_BANK[ctx.cause] ?? []));
    const cached = this.cache[event] ?? [];
    const pool = [...bank, ...cached];
    const text = fillTemplate(this.picker.pick(event, pool), this.values());
    return { text, source: cached.includes(text) ? 'cache' : 'bank' };
  }

  /** React to a game event. Never throws, never blocks. */
  event(event: EchoEvent, ctx: EchoContext = {}, priority = false): void {
    const now = this.clock();
    if (!priority && now - this.lastShown < DISPLAY_GAP_MS) return;
    this.lastShown = now;

    if (!aiAvailable() || now - this.lastAiCall < AI_MIN_INTERVAL_MS) {
      const { text, source } = this.fallback(event, ctx);
      this.say('ECHO', text, source, priority);
      return;
    }

    this.lastAiCall = now;
    const epoch = this.epoch;
    let settled = false;
    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      const { text, source } = this.fallback(event, ctx);
      this.say('ECHO', text, source, priority);
    }, AI_WAIT_MS);

    void this.linesFn(`Context: ${this.context(event, ctx)}\nWrite ECHO's line for this event.`, {
      system: PERSONA,
      timeoutMs: 9000,
      maxTokens: 60,
      temperature: 0.9,
    })
      .then((lines) => {
        const line = lines ? cleanLine(lines[0]) : null;
        if (line) this.remember(event, line);
        if (settled || epoch !== this.epoch) return;
        settled = true;
        clearTimeout(timer);
        if (line) this.say('ECHO', line, 'ai', priority);
        else {
          const { text, source } = this.fallback(event, ctx);
          this.say('ECHO', text, source, priority);
        }
      })
      .catch(() => undefined);
  }

  /** Show a line right away (hints, director notes). */
  say(speaker: Speaker, text: string, source: LineSource, priority = true): void {
    if (!text) return;
    bus.emit('echo:say', { speaker, text, source, priority });
  }

  /** Ask the model to rephrase something, grounded; falls back to `authored`. */
  rephrase(task: string, authored: string, ctx: EchoContext, priority = true): void {
    const now = this.clock();
    this.lastShown = now;
    if (!aiAvailable()) {
      this.say('ECHO', authored, 'bank', priority);
      return;
    }
    this.lastAiCall = now;
    const epoch = this.epoch;
    let settled = false;
    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      this.say('ECHO', authored, 'bank', priority);
    }, AI_WAIT_MS + 1000);
    void this.linesFn(
      `Context: ${this.context('hint', ctx)}\n${task}\nAuthored hint (the truth, do not contradict it): ${authored}`,
      {
        system: `${PERSONA} You may use up to 24 words for hints.`,
        timeoutMs: 9000,
        maxTokens: 80,
        temperature: 0.4,
      },
    )
      .then((lines) => {
        if (settled || epoch !== this.epoch) return;
        settled = true;
        clearTimeout(timer);
        const line = lines ? cleanLine(lines[0], 150) : null;
        this.say('ECHO', line ?? authored, line ? 'ai' : 'bank', priority);
      })
      .catch(() => undefined);
  }

  /* ----------------------------------------------------- The Corruptor */

  /** Called when the Kernel Core starts: ask once for a batch of taunts. */
  primeCorruptor(stats: Record<string, string | number>): void {
    this.corruptorLines = [];
    this.corruptorEpoch = this.epoch;
    if (!aiAvailable()) return;
    const epoch = this.epoch;
    void this.linesFn(
      `Run stats: ${JSON.stringify(stats)}\nWrite 6 different taunts, one per line, each under 14 words, that reference these stats.`,
      {
        system:
          'You are The Corruptor, the menacing but theatrical virus at the heart of a corrupted computer kernel in the game "Decodify". You taunt Patch, a debugger robot. No quotes, no numbering, no emojis.',
        timeoutMs: 12000,
        maxTokens: 220,
        temperature: 0.95,
      },
    )
      .then((lines) => {
        if (!lines || epoch !== this.epoch) return;
        this.corruptorLines = lines.map((line) => cleanLine(line)).filter((l): l is string => !!l).slice(0, 8);
      })
      .catch(() => undefined);
  }

  /** One taunt: the model's batch while it lasts, then the bank. */
  corruptor(): void {
    const fresh = this.corruptorEpoch === this.epoch ? this.corruptorLines.shift() : undefined;
    if (fresh) {
      this.say('CORRUPTOR', fresh, 'ai', true);
      return;
    }
    const text = fillTemplate(this.picker.pick('corruptor', CORRUPTOR_BANK), this.values());
    this.say('CORRUPTOR', text, 'bank', true);
  }

  /* ----------------------------------------------------------- cache */

  private remember(event: EchoEvent, line: string): void {
    const list = this.cache[event] ?? [];
    if (list.includes(line)) return;
    list.push(line);
    this.cache[event] = list.slice(-CACHE_PER_EVENT);
    try {
      if (typeof localStorage !== 'undefined') localStorage.setItem(CACHE_KEY, JSON.stringify(this.cache));
    } catch {
      // quota / private mode: the in-memory cache still works
    }
  }

  /** How many model-written lines are cached (shown in docs/tests). */
  cachedCount(): number {
    return ECHO_EVENTS.reduce((sum, e) => sum + (this.cache[e]?.length ?? 0), 0);
  }

  get status(): string {
    return aiStatus();
  }
}

export function formatTime(ms: number): string {
  const total = Math.max(0, ms) / 1000;
  const minutes = Math.floor(total / 60);
  const seconds = total - minutes * 60;
  return `${String(minutes).padStart(2, '0')}:${seconds.toFixed(1).padStart(4, '0')}`;
}

export const echo = new Echo();
