/**
 * Optional reference client for FreeLLMAPI or any OpenAI-compatible `/v1` gateway.
 *
 * The default target is FreeLLMAPI (https://freellmapi.co) at
 * `http://localhost:3001/v1`, or any OpenAI-compatible endpoint set via
 * `.env.local`. Every AI feature in Decodify goes through this file and has a
 * deterministic offline fallback (see src/ai/).
 *
 * Offline handling: the client tracks whether the gateway answers
 * (`aiStatus()`), and after a failure it stops calling for a cool-down so a
 * dead gateway costs nothing. Every call has a timeout and resolves `null`.
 *
 * Rules for the optional AI track (see docs/AI.md):
 *   1. read the endpoint and key from env, never hardcode them;
 *   2. always keep a non-AI fallback;
 *   3. never await a model call inside the game loop.
 */

import { bus } from '@/core/EventBus';
import type { AiStatus } from '@/types';

const DEFAULT_BASE_URL = '/llm/v1';
const DEFAULT_MODEL = 'auto';
const REQUEST_TIMEOUT_MS = 25_000;
/** After a failed call, skip the network for this long (offline cache mode). */
const OFFLINE_COOLDOWN_MS = 30_000;
/** At most this many requests in flight; extra asks resolve null at once. */
const MAX_IN_FLIGHT = 2;

let status: AiStatus = 'unknown';
let offlineUntil = 0;
let inFlight = 0;
/** Test hook override for `aiConfigured()`. */
let configuredOverride: boolean | undefined;

function now(): number {
  return typeof performance !== 'undefined' ? performance.now() : Date.now();
}

function setStatus(next: AiStatus): void {
  if (next === 'offline') offlineUntil = now() + OFFLINE_COOLDOWN_MS;
  if (next === status) return;
  status = next;
  bus.emit('ai:status', { status });
}

/** 'online' after a good reply, 'offline' after a failure, 'unknown' before any call. */
export function aiStatus(): AiStatus {
  return status;
}

/**
 * True when `.env.local` sets a gateway URL or key. With nothing configured the
 * game never touches the network, so a plain `npm run dev` shows zero console
 * errors and runs entirely on the offline fallbacks.
 */
export function aiConfigured(): boolean {
  if (configuredOverride !== undefined) return configuredOverride;
  return env('VITE_AI_BASE_URL') !== undefined || env('VITE_AI_API_KEY') !== undefined;
}

/** True when it is worth trying the network right now (configured, not in the cool-down). */
export function aiAvailable(): boolean {
  if (!aiConfigured()) return false;
  return status !== 'offline' || now() >= offlineUntil;
}

/** Test hook: forget everything learned about the gateway. */
export function resetAiStatus(next: AiStatus = 'unknown', configured: boolean | undefined = true): void {
  configuredOverride = configured;
  status = next;
  offlineUntil = next === 'offline' ? now() + OFFLINE_COOLDOWN_MS : 0;
  inFlight = 0;
}

export interface AiConfig {
  baseUrl: string;
  apiKey: string;
  model: string;
}

export interface AskOptions {
  /** Extra system instructions prepended to the prompt. */
  system?: string;
  temperature?: number;
  /** Give up after this long (default 25 s). */
  timeoutMs?: number;
  /** Cap the reply length (tokens). */
  maxTokens?: number;
}

interface ChatMessage {
  role: 'system' | 'user' | 'assistant';
  content: string;
}

interface ChatCompletion {
  choices?: Array<{ message?: { content?: string } }>;
}

function env(key: string): string | undefined {
  const value: unknown = import.meta.env?.[key];
  return typeof value === 'string' && value.length > 0 ? value : undefined;
}

export function aiConfig(): AiConfig {
  return {
    baseUrl: env('VITE_AI_BASE_URL') ?? DEFAULT_BASE_URL,
    apiKey: env('VITE_AI_API_KEY') ?? '',
    model: env('VITE_AI_MODEL') ?? DEFAULT_MODEL,
  };
}

/**
 * Ask the gateway for plain text. Returns `null` for every failure (offline,
 * CORS, timeout, bad status, empty reply) so callers can fall back silently.
 */
export async function ask(prompt: string, options: AskOptions = {}): Promise<string | null> {
  if (typeof fetch === 'undefined' || !aiAvailable() || inFlight >= MAX_IN_FLIGHT) return null;
  const { baseUrl, apiKey, model } = aiConfig();
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), options.timeoutMs ?? REQUEST_TIMEOUT_MS);
  inFlight += 1;

  const messages: ChatMessage[] = [];
  if (options.system) messages.push({ role: 'system', content: options.system });
  messages.push({ role: 'user', content: prompt });

  try {
    const response = await fetch(`${baseUrl.replace(/\/+$/, '')}/chat/completions`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(apiKey ? { Authorization: `Bearer ${apiKey}` } : {}),
      },
      body: JSON.stringify({
        model,
        messages,
        temperature: options.temperature ?? 0.7,
        ...(options.maxTokens ? { max_tokens: options.maxTokens } : {}),
      }),
      signal: controller.signal,
    });

    if (!response.ok) {
      setStatus('offline');
      return null;
    }

    const data = (await response.json()) as ChatCompletion;
    const text = data.choices?.[0]?.message?.content;
    const ok = typeof text === 'string' && text.trim() !== '';
    setStatus(ok ? 'online' : 'offline');
    return ok ? text.trim() : null;
  } catch {
    setStatus('offline');
    return null;
  } finally {
    clearTimeout(timeout);
    inFlight = Math.max(0, inFlight - 1);
  }
}

/**
 * Cheap boot-time check (`GET /models`). Fire and forget: it only sets the
 * HUD's "ECHO: online / offline cache" tag.
 */
export async function probeAi(timeoutMs = 4000): Promise<AiStatus> {
  if (typeof fetch === 'undefined' || !aiConfigured()) {
    setStatus('offline');
    return status;
  }
  const { baseUrl, apiKey } = aiConfig();
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetch(`${baseUrl.replace(/\/+$/, '')}/models`, {
      headers: apiKey ? { Authorization: `Bearer ${apiKey}` } : {},
      signal: controller.signal,
    });
    setStatus(response.ok ? 'online' : 'offline');
  } catch {
    setStatus('offline');
  } finally {
    clearTimeout(timeout);
  }
  return status;
}

/**
 * Ask for JSON and validate it before returning. A bad or unexpected shape
 * yields `null`, never a crash and never an unvalidated object.
 */
export async function askJson<T>(
  prompt: string,
  guard: (value: unknown) => value is T,
  options: AskOptions = {},
): Promise<T | null> {
  const system = [options.system, 'Reply with valid JSON only. No markdown fences, no commentary.']
    .filter(Boolean)
    .join('\n');

  const text = await ask(prompt, { ...options, system });
  if (!text) return null;

  const value = extractJson(text);
  return value !== undefined && guard(value) ? value : null;
}

/**
 * Pull the first JSON object/array out of a model reply: strips markdown
 * fences and any chatter around it. `undefined` when nothing parses.
 */
export function extractJson(text: string): unknown {
  const cleaned = text
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();
  try {
    return JSON.parse(cleaned) as unknown;
  } catch {
    // fall through: look for an embedded object or array
  }
  for (const [open, close] of [
    ['{', '}'],
    ['[', ']'],
  ] as const) {
    const start = cleaned.indexOf(open);
    const end = cleaned.lastIndexOf(close);
    if (start >= 0 && end > start) {
      try {
        return JSON.parse(cleaned.slice(start, end + 1)) as unknown;
      } catch {
        // try the next shape
      }
    }
  }
  return undefined;
}

/** Dialogue helper: turn a plain-text reply into short, non-empty lines. */
export async function askLines(prompt: string, options: AskOptions = {}): Promise<string[] | null> {
  const text = await ask(prompt, options);
  if (!text) return null;

  const lines = text
    .split(/\r?\n/)
    .map((line) => line.replace(/^[-*\d.\s]+/, '').trim())
    .filter(Boolean);

  return lines.length > 0 ? lines : null;
}
