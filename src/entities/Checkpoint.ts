import Phaser from 'phaser';
import { DEPTH, GAME } from '@/config/game';
import { bus } from '@/core/EventBus';
import { addGlow } from '@/core/fx';
import { TEX } from '@/core/textures';
import type { GameScene } from '@/scenes/GameScene';

const SAVE_COLUMN_HEIGHT = 10 * GAME.TILE_SIZE;

/**
 * A save terminal. Touch it once and Patch's state is "saved": the next death
 * respawns here instead of restarting the level, and collected data bits stay
 * collected.
 *
 * Like the goal, it stands on the floor of the tile it is placed in.
 */
export class Checkpoint extends Phaser.Physics.Arcade.Sprite {
  declare body: Phaser.Physics.Arcade.StaticBody;

  activated = false;
  /** Where the player respawns, in pixels (the centre of the placed tile). */
  readonly spawnX: number;
  readonly spawnY: number;

  constructor(scene: GameScene, x: number, y: number) {
    super(scene, x, y + GAME.TILE_SIZE / 2, TEX.checkpoint, 0);
    this.spawnX = x;
    this.spawnY = y;
    this.setOrigin(0.5, 1);
    this.setDepth(DEPTH.items);
    scene.add.existing(this);
    scene.physics.add.existing(this, true);
    // The trigger is a tall column, so a high jump or a ceiling walk over the
    // terminal still saves.
    this.body.setSize(24, SAVE_COLUMN_HEIGHT, false);
    this.body.setOffset(this.width / 2 - 12, this.height - SAVE_COLUMN_HEIGHT);
    scene.groups.checkpoints.add(this);
  }

  /** Returns true the first time only. */
  activate(): boolean {
    if (this.activated) return false;
    this.activated = true;
    this.setFrame(1);
    addGlow(this, 0x5bff9c, 2);

    const label = this.scene.add
      .text(this.x, this.y - 52, 'STATE SAVED', {
        fontFamily: GAME.MONO,
        fontSize: '12px',
        color: '#5bff9c',
        backgroundColor: '#0b1220cc',
        padding: { x: 6, y: 3 },
      })
      .setOrigin(0.5, 1)
      .setDepth(DEPTH.effects);
    this.scene.tweens.add({
      targets: label,
      y: label.y - 26,
      alpha: 0,
      delay: 700,
      duration: 700,
      onComplete: () => label.destroy(),
    });

    // A quick "boot" bounce on the monitor.
    this.scene.tweens.add({ targets: this, scaleY: 1.12, duration: 90, yoyo: true });

    bus.emit('sfx', { name: 'checkpoint' });
    bus.emit('checkpoint:activated', { x: this.spawnX, y: this.spawnY });
    return true;
  }
}
