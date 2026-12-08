import Phaser from 'phaser';
import { DEPTH, GAME } from '@/config/game';
import { TEX } from '@/core/textures';
import type { Hackable, HackValue } from '@/systems/terminalLogic';
import type { GameScene } from '@/scenes/GameScene';

export interface MovingPlatformOptions {
  /** Horizontal travel in tiles. */
  dx?: number;
  /** Vertical travel in tiles. */
  dy?: number;
  /** Average travel speed, px/s. */
  speed?: number;
}

/**
 * A platform that glides back and forth with a tween.
 *
 * The body is kinematic: gravity off, immovable on. `GameScene.carryRiders()`
 * moves the player by the platform's per-frame motion while they stand on it —
 * that is the whole trick, and it is the one thing to test if you change this
 * class.
 */
export class MovingPlatform extends Phaser.Physics.Arcade.Image implements Hackable {
  declare body: Phaser.Physics.Arcade.Body;

  private glide?: Phaser.Tweens.Tween;
  /** Speed the tween was built with; hacks scale time relative to it. */
  private baseSpeed = 80;

  constructor(scene: GameScene, x: number, y: number, options: MovingPlatformOptions = {}) {
    super(scene, x, y, TEX.platform);
    scene.add.existing(this);
    scene.physics.add.existing(this);
    this.setDepth(DEPTH.platforms);

    // Join the physics group *before* configuring the body. A Physics Group
    // applies its own defaults (immovable: false) when a body is added, so
    // configuring first would silently undo setImmovable and make the platform
    // pass-through.
    scene.groups.platforms.add(this);

    this.body.setAllowGravity(false);
    this.body.setImmovable(true);
    this.body.setSize(96, 18);
    this.body.setOffset(0, 3);

    const dx = (options.dx ?? 0) * GAME.TILE_SIZE;
    const dy = (options.dy ?? 0) * GAME.TILE_SIZE;
    const distance = Math.hypot(dx, dy);
    if (distance < 1) return;

    const speed = Math.max(10, options.speed ?? 80);
    this.baseSpeed = speed;
    const duration = (distance / speed) * 1000;

    this.glide = scene.tweens.add({
      targets: this,
      x: x + dx,
      y: y + dy,
      duration,
      yoyo: true,
      repeat: -1,
      ease: 'Sine.easeInOut',
    });
  }

  /** `speed` in px/s; 0 freezes the platform where it is. */
  applyHack(prop: string, value: HackValue): boolean {
    if (prop !== 'speed' || typeof value !== 'number' || !this.glide) return false;
    this.glide.timeScale = Phaser.Math.Clamp(value, 0, 600) / this.baseSpeed;
    return true;
  }
}
