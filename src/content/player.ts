import Phaser from 'phaser';
import { DEPTH } from '@/config/game';
import { TUNING } from '@/config/physics';
import { bus } from '@/core/EventBus';
import { Player } from '@/entities/Player';
import { gameState } from '@/systems/GameState';
import { input } from '@/systems/InputManager';
import { hasExploit } from '@/systems/exploits';
import { save } from '@/systems/SaveManager';
import { RewindBuffer } from '@/systems/RewindBuffer';
import { TEX } from '@/core/textures';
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
const NOCLIP_MS = 5000;
const NOCLIP_COOLDOWN_MS = 10000;
const NOCLIP_SPEED = 240;
const GHOST_TINTS = [0xff3d9e, 0x38f8ff];

/**
 * Patch, the debugger.
 *
 * Glitch Dash (Shift): a short horizontal burst with no gravity. While
 * dashing Patch "phases" and passes through `corrupt` tiles. One dash per
 * airtime; landing refills it. Speed, length and cooldown live in TUNING, so
 * they can be hacked live.
 *
 * Rewind (X): Patch records the last two seconds of its own state and can
 * jump back to the oldest snapshot. Three charges per level attempt
 * (`gameState.rewinds`).
 */
export class Patch extends Player {
  /**
   * What you actually see. The physics sprite is invisible so the skin can
   * squash and stretch without changing the collision box (Arcade resizes
   * bodies with scale).
   */
  readonly skin: Phaser.GameObjects.Sprite;
  private squash = { x: 1, y: 1 };
  private dashing = false;
  private dashStart = 0;
  private dashUntil = 0;
  private dashDir = 1;
  private cooldownUntil = 0;
  private airDashReady = true;
  private lastGhostAt = 0;
  private ghostIndex = 0;
  private readyFlashPending = false;
  private history = new RewindBuffer();
  private wasAirborne = false;
  private peakFall = 0;
  private noclipLeft = 0;
  private noclipReadyAt = 0;
  /** Last spot outside any wall, in case noclip runs out inside one. */
  private safeSpot = { x: 0, y: 0 };

  constructor(scene: Phaser.Scene, x: number, y: number, spec: PlayerSpec) {
    super(scene, x, y, spec);
    this.skin = scene.add.sprite(x, y, spec.texture, spec.anims.idle[0] ?? 0).setDepth(DEPTH.player);
    this.setVisible(false);
    scene.events.on('postupdate', this.syncSkin, this);
    this.once('destroy', () => {
      scene.events.off('postupdate', this.syncSkin, this);
      this.skin.destroy();
    });
    this.syncSkin();
  }

  override glowTarget(): Phaser.GameObjects.Sprite {
    return this.skin;
  }

  /** Copy frame, flip, tint and alpha to the visible skin, plus squash. */
  private syncSkin(): void {
    const skin = this.skin;
    if (!skin.active) return;
    if (skin.frame.name !== this.frame.name || skin.texture.key !== this.texture.key) {
      skin.setTexture(this.texture.key, this.frame.name);
    }
    const { offsetY, height } = this.spec.body;
    const feet = this.flipY ? (this.height - offsetY - height) / this.height : (offsetY + height) / this.height;
    skin.setOrigin(0.5, feet);
    skin.setPosition(this.x, this.y + (feet - 0.5) * this.height);
    skin.setFlip(this.flipX, this.flipY);
    skin.setAlpha(this.alpha);
    skin.setScale(this.squash.x, this.squash.y);
    if (this.isTinted) {
      skin.tintFill = this.tintFill;
      skin.setTint(this.tintTopLeft);
    } else if (skin.isTinted) {
      skin.clearTint();
    }
  }

  /** Squash on landing, stretch on take-off. Visual only. */
  private squashTo(x: number, y: number): void {
    this.scene.tweens.killTweensOf(this.squash);
    this.squash.x = x;
    this.squash.y = y;
    this.scene.tweens.add({ targets: this.squash, x: 1, y: 1, duration: 150, ease: 'Quad.easeOut' });
  }

  /** A puff of dust at the feet. */
  private dust(amount: number): void {
    const feetY = this.gravityDir > 0 ? this.body.bottom : this.body.top;
    const puff = this.scene.add.particles(this.x, feetY, TEX.particle, {
      speedX: { min: -90, max: 90 },
      speedY: { min: -40 * this.gravityDir, max: -5 * this.gravityDir },
      lifespan: 320,
      scale: { start: 0.8, end: 0 },
      alpha: { start: 0.7, end: 0 },
      tint: 0x9fb4cc,
      emitting: false,
    });
    puff.setDepth(DEPTH.player - 1);
    puff.explode(amount);
    this.scene.time.delayedCall(450, () => puff.destroy());
  }

  get isDashing(): boolean {
    return this.dashing;
  }

  override isPhasing(): boolean {
    return this.dashing;
  }

  override update(time: number, delta: number): void {
    if (this.dead) return;

    const wantsNoclip = input.consumeNoclip();
    if (this.noclipping) {
      this.updateNoclip(time, delta);
      return;
    }
    if (wantsNoclip) this.tryStartNoclip(time);
    if (this.noclipping) return;

    if (input.consumeRewind()) {
      this.tryRewind(time);
      return;
    }

    const wantsDash = input.consumeDash();
    const onGround = this.grounded;
    if (onGround) this.airDashReady = true;

    // Landing thud: only after a real fall, not every bump.
    if (onGround && this.wasAirborne && this.peakFall > 260) {
      bus.emit('sfx', { name: 'land' });
      const hard = Math.min(1, (this.peakFall - 260) / 500);
      this.squashTo(1.15 + 0.15 * hard, 0.82 - 0.1 * hard);
      this.dust(4 + Math.round(4 * hard));
    }
    if (onGround) this.peakFall = 0;
    else this.peakFall = Math.max(this.peakFall, this.body.velocity.y * this.gravityDir);
    this.wasAirborne = !onGround;

    const vyBefore = this.body.velocity.y * this.gravityDir;
    super.update(time, delta);

    // Inside update() only a jump makes Patch move sharply upward (springs and
    // stomps happen in physics callbacks), so a big upward change is a jump,
    // even when a quick tap cuts it on the same frame.
    const vy = this.body.velocity.y * this.gravityDir;
    if (vy < -100 && vy < vyBefore - 150) {
      bus.emit('sfx', { name: 'jump' });
      this.squashTo(0.82, 1.2);
      if (onGround) this.dust(3);
    }

    if (wantsDash) this.tryStartDash(time);
    if (this.dashing) this.updateDash(time);

    if (this.readyFlashPending && !this.dashing && time >= this.cooldownUntil) {
      this.readyFlashPending = false;
      bus.emit('dash:changed', { ready: true });
      this.setTintFill(0xffffff);
      this.scene.time.delayedCall(60, () => {
        if (!this.dead) this.clearTint();
      });
    }

    this.record(time);
  }

  /* ------------------------------------------------------------ noclip */

  private tryStartNoclip(time: number): void {
    if (!hasExploit('noclip', (f) => save.hasFragment(f))) return;
    if (time < this.noclipReadyAt) {
      bus.emit('sfx', { name: 'denied' });
      return;
    }
    this.dashing = false;
    this.noclipping = true;
    this.noclipLeft = NOCLIP_MS;
    this.safeSpot = { x: this.x, y: this.y };
    this.body.setAllowGravity(false);
    this.setAlpha(0.5).setTint(0xffd700);
    bus.emit('sfx', { name: 'dash' });
    bus.emit('toast', { text: 'sudo noclip: 5 seconds' });
  }

  private updateNoclip(time: number, delta: number): void {
    input.consumeJump();
    input.consumeDash();
    input.consumeRewind();
    const level = (this.scene as GameScene).level;
    const dx = (input.right ? 1 : 0) - (input.left ? 1 : 0);
    const dy = (input.down ? 1 : 0) - (input.jumpHeld ? 1 : 0);
    this.body.setVelocity(dx * NOCLIP_SPEED, dy * NOCLIP_SPEED);
    // Stay inside the map.
    this.x = Phaser.Math.Clamp(this.x, 16, level.widthPx - 16);
    this.y = Phaser.Math.Clamp(this.y, 16, level.heightPx - 16);
    if (!this.insideWall()) this.safeSpot = { x: this.x, y: this.y };

    this.noclipLeft -= delta;
    if (this.noclipLeft > 0) return;
    const stuck = this.insideWall();
    this.stopNoclip();
    if (stuck) this.body.reset(this.safeSpot.x, this.safeSpot.y);
    this.body.setVelocity(0, 0);
    this.history.clear();
    this.noclipReadyAt = time + NOCLIP_COOLDOWN_MS;
  }

  private insideWall(): boolean {
    const level = (this.scene as GameScene).level;
    const { left, right, top, bottom, center } = this.body;
    return [left + 1, right - 1].some((px) =>
      [top + 1, center.y, bottom - 1].some((py) => level.isSolidAt(px, py)),
    );
  }

  private stopNoclip(): void {
    if (!this.noclipping) return;
    this.noclipping = false;
    this.body.setAllowGravity(true);
    this.setAlpha(1).clearTint();
  }

  /* ------------------------------------------------------------ rewind */

  private record(time: number): void {
    this.history.record({
      t: time,
      x: this.x,
      y: this.y,
      vx: this.body.velocity.x,
      vy: this.body.velocity.y,
      flipX: this.flipX,
    });
  }

  private tryRewind(time: number): void {
    // Never rewind into a spot the goo has risen over since.
    const scene = this.scene as GameScene;
    const oldest = this.history.target(time, (s) => !scene.isLethalAt(s.x, s.y));
    if (!oldest) {
      bus.emit('sfx', { name: 'denied' });
      return;
    }
    if (!gameState.useRewind()) {
      bus.emit('sfx', { name: 'denied' });
      bus.emit('toast', { text: 'No rewind charges left in this attempt.' });
      return;
    }

    if (this.dashing) {
      this.dashing = false;
      this.body.setAllowGravity(true);
    }

    this.drawRewindTrail();

    this.body.reset(oldest.x, oldest.y);
    this.body.setVelocity(oldest.vx, oldest.vy);
    this.setFlipX(oldest.flipX);
    this.history.clear();
    // A short grace window: you rewound *away* from danger.
    this.invulnUntil = Math.max(this.invulnUntil, time + 450);

    const cam = this.scene.cameras.main;
    cam.flash(220, 56, 248, 255);
    cam.shake(120, 0.004);
    bus.emit('sfx', { name: 'rewind' });
  }

  /** Cyan afterimages along the rewound path, fading from newest to oldest. */
  private drawRewindTrail(): void {
    const samples = this.history.samples.filter((_, i) => i % 5 === 0);
    samples.forEach((snap, i) => {
      const ghost = this.scene.add
        .image(snap.x, snap.y, this.texture.key, this.frame.name)
        .setFlipX(snap.flipX)
        .setTint(0x38f8ff)
        .setAlpha(0.15 + 0.5 * (i / Math.max(1, samples.length)))
        .setDepth(DEPTH.player - 1)
        .setBlendMode(Phaser.BlendModes.ADD);
      this.scene.tweens.add({
        targets: ghost,
        alpha: 0,
        delay: (samples.length - i) * 12,
        duration: 320,
        onComplete: () => ghost.destroy(),
      });
    });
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
    if (!this.grounded) this.airDashReady = false;
    this.body.setAllowGravity(false);
    this.setFlipX(this.dashDir < 0);
    this.scene.cameras.main.shake(60, 0.002);
    bus.emit('sfx', { name: 'dash' });
    bus.emit('dash:changed', { ready: false });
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
    this.readyFlashPending = true;
  }

  /** An afterimage: the current frame, tinted, fading out where Patch was. */
  private spawnGhost(): void {
    const tint = GHOST_TINTS[this.ghostIndex++ % GHOST_TINTS.length];
    const ghost = this.scene.add
      .image(this.x + Phaser.Math.Between(-1, 1), this.y, this.texture.key, this.frame.name)
      .setFlipX(this.flipX)
      .setFlipY(this.flipY)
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
    this.stopNoclip();
    this.dashing = false;
    super.kill();
  }

  override revive(x: number, y: number, time: number): void {
    this.dashing = false;
    this.airDashReady = true;
    this.cooldownUntil = 0;
    this.readyFlashPending = false;
    this.history.clear();
    this.body.setAllowGravity(true);
    super.revive(x, y, time);
    bus.emit('dash:changed', { ready: true });
  }
}

/** The factory the game calls to create the hero. */
export function createPlayer(scene: GameScene, x: number, y: number): Player {
  return new Patch(scene, x, y, PLAYER_SPEC);
}
