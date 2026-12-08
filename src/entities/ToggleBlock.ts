import Phaser from 'phaser';
import { DEPTH, GAME } from '@/config/game';
import { TEX } from '@/core/textures';
import type { Hackable, HackValue } from '@/systems/terminalLogic';
import type { GameScene } from '@/scenes/GameScene';

/**
 * A rectangle of "data blocks" whose `solid` flag can be rewritten: a bridge
 * that does not exist yet, or a door that should not.
 *
 * `x, y` is the top-left tile, `w, h` the size in tiles.
 */
export class ToggleBlock extends Phaser.GameObjects.TileSprite implements Hackable {
  declare body: Phaser.Physics.Arcade.StaticBody;

  private solid: boolean;
  /** Set while we wait for the player to step out before turning solid. */
  private pending = false;
  private outline: Phaser.GameObjects.Rectangle;

  constructor(scene: GameScene, x: number, y: number, w: number, h: number, solid: boolean) {
    const size = GAME.TILE_SIZE;
    const width = Math.max(1, w) * size;
    const height = Math.max(1, h) * size;
    const cx = x - size / 2 + width / 2;
    const cy = y - size / 2 + height / 2;
    super(scene, cx, cy, width, height, TEX.tileData);
    this.solid = solid;
    this.setDepth(DEPTH.tiles + 2);
    scene.add.existing(this);
    scene.physics.add.existing(this, true);
    scene.groups.blocks.add(this);

    this.outline = scene.add
      .rectangle(cx, cy, width - 2, height - 2)
      .setStrokeStyle(1, 0x38f8ff, 0.7)
      .setDepth(DEPTH.tiles + 3);

    // Walkers ask the level whether there is floor ahead.
    scene.level.addDynamicSolid(
      (px, py) =>
        this.solid &&
        px >= this.body.left &&
        px < this.body.right &&
        py >= this.body.top &&
        py < this.body.bottom,
    );

    this.refresh();
  }

  applyHack(prop: string, value: HackValue): boolean {
    if (prop !== 'solid' || typeof value !== 'boolean') return false;
    this.solid = value;
    this.refresh();
    return true;
  }

  preUpdate(): void {
    if (this.pending && !this.playerInside()) {
      this.pending = false;
      this.body.enable = true;
    }
  }

  override addedToScene(): void {
    super.addedToScene();
    this.scene.sys.updateList.add(this);
  }

  override removedFromScene(): void {
    super.removedFromScene();
    this.scene.sys.updateList.remove(this);
  }

  private refresh(): void {
    this.setAlpha(this.solid ? 1 : 0.18);
    this.outline.setAlpha(this.solid ? 1 : 0.55);
    // Never materialise on top of the player: wait until they are clear.
    this.pending = this.solid && this.playerInside();
    this.body.enable = this.solid && !this.pending;
  }

  private playerInside(): boolean {
    const player = (this.scene as GameScene).player;
    if (!player?.body) return false;
    const p = player.body;
    const b = this.body;
    return p.right > b.left && p.left < b.right && p.bottom > b.top && p.top < b.bottom;
  }
}
