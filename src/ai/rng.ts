/** Small deterministic helpers shared by the AI fallbacks. No Phaser. */

/** mulberry32: a tiny, fast, seedable PRNG. Returns floats in [0, 1). */
export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Today's seed as YYYYMMDD in local time, e.g. 20261208. */
export function dailySeed(date = new Date()): number {
  return date.getFullYear() * 10000 + (date.getMonth() + 1) * 100 + date.getDate();
}

/** Integer in [min, max], inclusive. */
export function randInt(rng: () => number, min: number, max: number): number {
  return min + Math.floor(rng() * (max - min + 1));
}

export function pick<T>(rng: () => number, items: readonly T[]): T {
  return items[Math.floor(rng() * items.length) % items.length];
}

/**
 * Picks lines from a bank without ever repeating the previous pick for the
 * same key (as long as the bank has two or more lines).
 */
export class LinePicker {
  private last = new Map<string, string>();

  constructor(private rng: () => number = Math.random) {}

  pick(key: string, lines: readonly string[]): string {
    if (lines.length === 0) return '';
    const previous = this.last.get(key);
    const pool = lines.length > 1 ? lines.filter((line) => line !== previous) : lines;
    const choice = pool[Math.floor(this.rng() * pool.length) % pool.length];
    this.last.set(key, choice);
    return choice;
  }
}

/** Fill `{name}` placeholders; unknown names are left as they are. */
export function fillTemplate(template: string, values: Record<string, string | number>): string {
  return template.replace(/\{(\w+)\}/g, (match, name: string) =>
    name in values ? String(values[name]) : match,
  );
}
