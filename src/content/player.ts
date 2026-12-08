import Phaser from 'phaser';
import { DEPTH } from '@/config/game';
import { TUNING } from '@/config/physics';
import { bus } from '@/core/EventBus';
import { Player } from '@/entities/Player';
import { input } from '@/systems/InputManager';
import type { GameScene } from '@/scenes/GameScene';

/**
 * ┌──────────────────────────────────────────────────────────────────┐
 * │  YOUR CHARACTER LIVES HERE                                       │
 * └──────────────────────────────────────────────────────────────────┘
 *
 * The hero sheet is 8 frames of 32×32 in this order:
 *
 *   0 idle | 1 2 3 4 run | 5 jump | 6 fall | 7 hurt
 *
 * The art is generated in src/core/textures.ts (`drawHero`): Patch, a small
 * debugger bot. Abilities live in the `Patch` subclass below.
 */
export interface PlayerSpec {
  texture: string;
  body: { width: number; height: number; offsetX: number; offsetY: number };
  anims: {
    idle: number[];
    run: number[];
    jump: number[];
    fall: number[];
    hurt: number[];
  };
  runFrameRate: number;
}

export const PLAYER_SPEC: PlayerSpec = {
  texture: 'hero',
  body: { width: 16, height: 24, offsetX: 8, offsetY: 5 },
  anims: {
    idle: [0],
    run: [1, 2, 3, 4],
    jump: [5],
    fall: [6],
    hurt: [7],
  },
  runFrameRate: 12,
};

/** A dash that is inside a corrupt block keeps going (up to this long) so it never ends stuck. */
const MAX_PHASE_MS = 900;
const GHOST_EVERY_MS = 24;
const GHOST_TINTS = [0xff3d9e, 0x38f8ff];

/**
 * Patch, the debugger.
 *
 * Glitch Dash (Shift): a short horizontal burst with no gravity. While
 * dashing Patch "phases" and passes through `corrupt` tiles. One dash per
 * airtime; landing refills it. Speed, length and cooldown live in TUNING, so
 * they can be hacked live.
 */
export class Patch extends Player {
  private dashing = false;
  private dashStart = 0;
  private dashUntil = 0;
  private dashDir = 1;
  private cooldownUntil = 0;
  private airDashReady = true;
  private lastGhostAt = 0;
  private ghostIndex = 0;
  private readyFlashPending = false;

  get isDashing(): boolean {
    return this.dashing;
  }

  override isPhasing(): boolean {
    return this.dashing;
  }

  override update(time: number, delta: number): void {
    if (this.dead) return;

    const wantsDash = input.consumeDash();
    if (this.body.blocked.down) this.airDashReady = true;

    super.update(time, delta);

    if (wantsDash) this.tryStartDash(time);
    if (this.dashing) this.updateDash(time);

    if (this.readyFlashPending && !this.dashing && time >= this.cooldownUntil) {
      this.readyFlashPending = false;
      this.setTintFill(0xffffff);
      this.scene.time.delayedCall(60, () => {
        if (!this.dead) this.clearTint();
      });
    }
  }

  private tryStartDash(time: number): void {
    if (this.dashing || time < this.cooldownUntil || !this.airDashReady) {
      bus.emit('sfx', { name: 'denied' });
      return;
    }
    const held = (input.right ? 1 : 0) - (input.left ? 1 : 0);
    this.dashDir = held !== 0 ? held : this.direction;
    this.dashing = true;
    this.dashStart = time;
    this.dashUntil = time + TUNING.dashMs;
    if (!this.body.blocked.down) this.airDashReady = false;
    this.body.setAllowGravity(false);
    this.setFlipX(this.dashDir < 0);
    this.scene.cameras.main.shake(60, 0.002);
    bus.emit('sfx', { name: 'dash' });
  }

  private updateDash(time: number): void {
    const level = (this.scene as GameScene).level;
    const body = this.body;
    const insideCorrupt =
      level?.overlapsCorrupt(body.left, body.top, body.right, body.bottom) ?? false;
    const overrun = time - this.dashStart >= MAX_PHASE_MS;

    if (time >= this.dashUntil && (!insideCorrupt || overrun)) {
      this.endDash(time);
      return;
    }

    body.setMaxVelocity(Math.max(TUNING.dashSpeed, TUNING.maxRun * 2.2), TUNING.maxFall);
    body.setVelocity(this.dashDir * TUNING.dashSpeed, 0);

    if (time - this.lastGhostAt >= GHOST_EVERY_MS) {
      this.lastGhostAt = time;
      this.spawnGhost();
    }
  }

  private endDash(time: number): void {
    if (!this.dashing) return;
    this.dashing = false;
    this.body.setAllowGravity(true);
    this.body.setVelocityX(this.dashDir * TUNING.maxRun);
    this.cooldownUntil = time + TUNING.dashCooldownMs;
    this.readyFlashPending = TUNING.dashCooldownMs > 120;
  }

  /** An afterimage: the current frame, tinted, fading out where Patch was. */
  private spawnGhost(): void {
    const tint = GHOST_TINTS[this.ghostIndex++ % GHOST_TINTS.length];
    const ghost = this.scene.add
      .image(this.x + Phaser.Math.Between(-1, 1), this.y, this.texture.key, this.frame.name)
      .setFlipX(this.flipX)
      .setTint(tint)
      .setAlpha(0.65)
      .setDepth(DEPTH.player - 1)
      .setBlendMode(Phaser.BlendModes.ADD);
    this.scene.tweens.add({
      targets: ghost,
      alpha: 0,
      scaleX: 1.25,
      duration: 260,
      onComplete: () => ghost.destroy(),
    });
  }

  override kill(): void {
    this.dashing = false;
    super.kill();
  }

  override revive(x: number, y: number, time: number): void {
    this.dashing = false;
    this.airDashReady = true;
    this.cooldownUntil = 0;
    this.body.setAllowGravity(true);
    super.revive(x, y, time);
  }
}

/** The factory the game calls to create the hero. */
export function createPlayer(scene: GameScene, x: number, y: number): Player {
  return new Patch(scene, x, y, PLAYER_SPEC);
}
