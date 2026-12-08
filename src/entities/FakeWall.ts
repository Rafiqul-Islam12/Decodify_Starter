import Phaser from 'phaser';
import { DEPTH, GAME } from '@/config/game';
import { resolveTheme } from '@/config/theme';
import { TEX } from '@/core/textures';
import type { GameScene } from '@/scenes/GameScene';

const GLITCH_EVERY_MS = 900;
const GLITCH_MS = 110;

/**
 * Looks like a wall, is not one: Patch walks straight through. Now and then a
 * tile twitches, which is the only clue. `x, y` is the top-left tile's centre.
 */
export class FakeWall extends Phaser.GameObjects.Container {
  private tiles: Phaser.GameObjects.Image[] = [];
  private area: Phaser.Geom.Rectangle;
  private tint: number;
  private elapsed = 0;
  private glitched?: Phaser.GameObjects.Image;

  constructor(scene: GameScene, x: number, y: number, w: number, h: number) {
    super(scene, x, y);
    const size = GAME.TILE_SIZE;
    this.tint = resolveTheme(scene.levelDef.theme).tile;
    for (let row = 0; row < h; row++) {
      for (let col = 0; col < w; col++) {
        const key = row === 0 ? TEX.tileGrass : TEX.tileDirt;
        const tile = scene.add.image(col * size, row * size, key).setTint(this.tint);
        this.tiles.push(tile);
      }
    }
    this.add(this.tiles);
    this.area = new Phaser.Geom.Rectangle(x - size / 2, y - size / 2, w * size, h * size);
    scene.add.existing(this);
    this.setDepth(DEPTH.player + 1);
    scene.addTicker((delta) => this.tick(scene, delta));
  }

  private tick(scene: GameScene, delta: number): void {
    this.elapsed += delta;
    const inside = this.area.contains(scene.player.x, scene.player.y);
    this.setAlpha(Phaser.Math.Linear(this.alpha, inside ? 0.3 : 1, 0.2));

    const glitching = this.elapsed % GLITCH_EVERY_MS < GLITCH_MS;
    if (glitching && !this.glitched) {
      this.glitched = Phaser.Utils.Array.GetRandom(this.tiles);
      this.glitched.setTint(0xff3d9e);
      this.glitched.x += 3;
    } else if (!glitching && this.glitched) {
      this.glitched.setTint(this.tint);
      this.glitched.x -= 3;
      this.glitched = undefined;
    }
  }
}
