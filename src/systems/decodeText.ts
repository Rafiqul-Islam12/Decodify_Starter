/** The Decodify effect: scrambled glyphs that resolve letter by letter. */

const GLYPHS = '#$%&@?!<>[]{}/\=+*01';

/** `revealed` letters are readable; the rest are glyphs that change with `tick`. */
export function decodeText(text: string, revealed: number, tick: number): string {
  return Array.from(text, (char, i) =>
    i < revealed || char === ' ' || char === '\n' ? char : GLYPHS[(i * 7 + tick) % GLYPHS.length],
  ).join('');
}
