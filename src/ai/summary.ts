import { aiAvailable, askLines } from '@/ai/client';
import { SUMMARY_TEMPLATES } from '@/ai/lines';
import { LinePicker, fillTemplate } from '@/ai/rng';
import type { ThemeName } from '@/types';

/**
 * The Result screen's one-line run summary, written like a git commit:
 *   fix(heap): survived Memory Heap after 7 deaths, 2 rewinds
 * The template version is shown at once; a model-written line replaces it if
 * one arrives in time and passes the format check.
 */

export interface RunFacts {
  outcome: 'complete' | 'gameover';
  levelName: string;
  theme?: ThemeName;
  timeText: string;
  deaths: number;
  rewinds: number;
  tokensSpent: number;
  terminals: number;
}

const SCOPES: Record<ThemeName, string> = {
  boot: 'boot',
  heap: 'heap',
  network: 'net',
  recycle: 'trash',
  kernel: 'kernel',
};

export const COMMIT_PATTERN = /^(feat|fix|perf|refactor|chore|test|docs|revert|wip|style|build|ci)(\([a-z0-9._-]{1,16}\))?!?: \S.{4,90}$/;

const picker = new LinePicker();

export function scopeFor(theme?: ThemeName): string {
  return SCOPES[theme ?? 'boot'] ?? 'core';
}

/** Deterministic-shape fallback; always matches COMMIT_PATTERN. */
export function templateSummary(facts: RunFacts, choose: LinePicker = picker): string {
  const bank =
    facts.outcome === 'gameover'
      ? SUMMARY_TEMPLATES.gameover
      : facts.deaths === 0
        ? SUMMARY_TEMPLATES.flawless
        : SUMMARY_TEMPLATES.complete;
  const line = fillTemplate(choose.pick(`summary-${facts.outcome}`, bank), {
    scope: scopeFor(facts.theme),
    name: facts.levelName.toLowerCase(),
    time: facts.timeText,
    deaths: facts.deaths,
    rewinds: facts.rewinds,
    tokens: facts.tokensSpent,
    terminals: facts.terminals,
  });
  return line.length > 96 ? `${line.slice(0, 95)}…` : line;
}

/** Accept a model line only if it really looks like a conventional commit. */
export function acceptSummary(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const line = raw
    .split(/\r?\n/)[0]
    .replace(/^[`"'\s]+|[`"'\s]+$/g, '')
    .trim();
  return COMMIT_PATTERN.test(line) ? line : null;
}

/** Fire-and-forget: resolves the model's line, or null (keep the template). */
export async function aiSummary(facts: RunFacts, scope = scopeFor(facts.theme)): Promise<string | null> {
  if (!aiAvailable()) return null;
  const lines = await askLines(
    `Run facts: ${JSON.stringify(facts)}\nWrite ONE conventional-commit message summarising this run, scope "${scope}", max 80 chars, e.g. "fix(heap): survived overflow after 7 deaths, 2 rewinds". Output the line only.`,
    {
      system: 'You write witty but accurate git commit messages for a game called Decodify.',
      temperature: 0.8,
      timeoutMs: 8000,
      maxTokens: 50,
    },
  );
  return acceptSummary(lines?.[0]);
}
