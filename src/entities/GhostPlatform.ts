import Phaser from 'phaser';
import { DEPTH, GAME } from '@/config/game';
import type { GameScene } from '@/scenes/GameScene';

const REVEAL = 190;
const WARN_MS = 450;
const THICKNESS = 12;

/**
 * A deleted file that still holds weight: a one-way platform that is nearly
 * invisible until Patch comes near. With `onMs`/`offMs` it also stops existing
 * for a while, and flickers before it does.
 *
 * `x, y` is the left tile's centre, `w` the width in tiles.
 */
export class GhostPlatform extends Phaser.GameObjects.Rectangle {
  declare body: Phaser.Physics.Arcade.StaticBody;

  private elapsed = 0;

  constructor(scene: GameScene, x: number, y: number, w: number, onMs: number, offMs: number) {
    const size = GAME.TILE_SIZE;
    const width = Math.max(1, w) * size;
    const cx = x - size / 2 + width / 2;
    const top = y - size / 2;
    super(scene, cx, top + THICKNESS / 2, width, THICKNESS, 0xbfd8ff, 0.5);
    this.setStrokeStyle(1, 0xffffff, 0.9).setDepth(DEPTH.platforms);
    scene.add.existing(this);
    scene.physics.add.existing(this, true);
    this.body.checkCollision.down = false;
    this.body.checkCollision.left = false;
    this.body.checkCollision.right = false;
    scene.groups.blocks.add(this);

    scene.addTicker((delta) => {
      this.elapsed += delta;
      const phase = offMs > 0 ? this.elapsed % (onMs + offMs) : 0;
      const solid = offMs <= 0 || phase < onMs;
      this.body.enable = solid;

      const near =
        Phaser.Math.Distance.Between(cx, top, scene.player.x, scene.player.y) < REVEAL;
      const warning = solid && offMs > 0 && phase > onMs - WARN_MS;
      const flicker = warning && Math.floor(this.elapsed / 70) % 2 === 0;
      this.setAlpha(!solid || flicker ? 0.1 : near ? 0.95 : 0.16);
    });
  }
}
