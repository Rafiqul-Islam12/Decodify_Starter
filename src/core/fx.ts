import Phaser from 'phaser';

/**
 * Small visual-effects helpers.
 *
 * Glow uses Phaser's WebGL preFX pipeline. On the Canvas renderer (or any
 * browser without WebGL) `preFX` is null and these calls quietly do nothing,
 * so the game looks plainer but never breaks.
 */

const CRT_KEY = 'decodify.crt.v1';

type FxCapable = Phaser.GameObjects.GameObject & {
  preFX?: Phaser.GameObjects.Components.FX | null;
};

/** Add a soft neon glow to a sprite or image (WebGL only). */
export function addGlow(object: FxCapable, color: number, strength = 2): void {
  try {
    object.preFX?.addGlow(color, strength, 0, false, 0.1, 10);
  } catch {
    // FX pipeline unavailable: plain sprite is fine.
  }
}

/** Remove every preFX from an object (for example, when a glow should stop). */
export function clearFx(object: FxCapable): void {
  try {
    object.preFX?.clear();
  } catch {
    // ignore
  }
}

/** CRT scanline preference, persisted. Defaults to on. */
export function loadCrtEnabled(): boolean {
  try {
    if (typeof localStorage === 'undefined') return true;
    return localStorage.getItem(CRT_KEY) !== '0';
  } catch {
    return true;
  }
}

export function saveCrtEnabled(enabled: boolean): void {
  try {
    if (typeof localStorage !== 'undefined') localStorage.setItem(CRT_KEY, enabled ? '1' : '0');
  } catch {
    // ignore
  }
}
