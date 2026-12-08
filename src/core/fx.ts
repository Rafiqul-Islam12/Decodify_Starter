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

/** Colourful horizontal slices that tear across the screen for a moment. */
function glitchSlices(scene: Phaser.Scene, count: number, depth: number): void {
  const { width, height } = scene.scale;
  for (let i = 0; i < count; i++) {
    const slice = scene.add
      .rectangle(
        Phaser.Math.Between(0, width),
        Phaser.Math.Between(0, height),
        Phaser.Math.Between(80, 480),
        Phaser.Math.Between(2, 16),
        Phaser.Utils.Array.GetRandom([0x38f8ff, 0xff3d9e, 0xffffff, 0x5bff9c]),
        0.6,
      )
      .setScrollFactor(0)
      .setDepth(depth)
      .setBlendMode(Phaser.BlendModes.ADD);
    scene.tweens.add({
      targets: slice,
      x: slice.x + Phaser.Math.Between(-120, 120),
      alpha: 0,
      delay: Phaser.Math.Between(0, 140),
      duration: Phaser.Math.Between(120, 320),
      ease: 'Stepped',
      onComplete: () => slice.destroy(),
    });
  }
}

/** Glitch scene transition, in: call at the end of a scene's create(). */
export function glitchIn(scene: Phaser.Scene): void {
  try {
    glitchSlices(scene, 14, 190);
    scene.cameras.main.shake(140, 0.004);
  } catch {
    // purely cosmetic
  }
}

/**
 * Glitch scene transition, out: tear the screen, then run `next` (usually a
 * scene start). Safe to call twice; only the first call goes through.
 */
const leaving = new WeakMap<Phaser.Scene, number>();

export function glitchOut(scene: Phaser.Scene, next: () => void, ms = 180): void {
  const now = scene.time.now;
  const last = leaving.get(scene);
  if (last !== undefined && now - last < ms + 250) return;
  leaving.set(scene, now);
  try {
    glitchSlices(scene, 18, 190);
    scene.cameras.main.flash(ms, 56, 248, 255, true);
  } catch {
    // cosmetic only
  }
  scene.time.delayedCall(ms, next);
}
