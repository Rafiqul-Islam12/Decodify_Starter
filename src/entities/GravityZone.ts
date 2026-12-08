import Phaser from 'phaser';
import { DEPTH, GAME } from '@/config/game';
import { TEX } from '@/core/textures';
import type { Hackable, HackValue, ZoneRect } from '@/systems/terminalLogic';
import type { GameScene } from '@/scenes/GameScene';

/**
 * A region with its own gravity multiplier: 1 normal, 0.35 floaty, -1 flipped.
 * Affects Patch only. `x, y` is the top-left tile, `w, h` the size in tiles.
 */
export class GravityZone implements Hackable {
  readonly rect: ZoneRect;
  private frame: Phaser.GameObjects.Rectangle;
  private arrows: Phaser.GameObjects.TileSprite;
  private label: Phaser.GameObjects.Text;
  readonly anchor: Phaser.GameObjects.Zone;

  constructor(scene: GameScene, x: number, y: number, w: number, h: number, scale: number) {
    const size = GAME.TILE_SIZE;
    const left = x - size / 2;
    const top = y - size / 2;
    const width = Math.max(1, w) * size;
    const height = Math.max(1, h) * size;
    this.rect = { left, top, right: left + width, bottom: top + height, scale };

    const cx = left + width / 2;
    const cy = top + height / 2;
    this.anchor = scene.add.zone(cx, cy, width, height);
    this.frame = scene.add.rectangle(cx, cy, width, height, 0x38f8ff, 0.06).setDepth(DEPTH.oneway);
    this.arrows = scene.add.tileSprite(cx, cy, width, height, TEX.arrow).setDepth(DEPTH.oneway);
    this.label = scene.add
      .text(left + 4, top + 4, '', { fontFamily: GAME.MONO, fontSize: '11px', color: '#9ff6ff' })
      .setDepth(DEPTH.oneway);

    scene.hack.addZone(this);
    this.refresh();
  }

  applyHack(prop: string, value: HackValue): boolean {
    if (prop !== 'gravity' || typeof value !== 'number') return false;
    this.rect.scale = value;
    this.refresh();
    return true;
  }

  /** Drift the arrows the way things fall inside this zone. */
  update(delta: number): void {
    if (this.rect.scale === 1) return;
    this.arrows.tilePositionY -= this.rect.scale * delta * 0.05;
  }

  private refresh(): void {
    const { scale } = this.rect;
    const active = scale !== 1;
    const colour = scale < 0 ? 0xff7ac6 : 0x38f8ff;
    this.frame.setFillStyle(colour, active ? 0.1 : 0.03).setStrokeStyle(1, colour, active ? 0.8 : 0.25);
    this.arrows.setVisible(active).setTint(colour).setAlpha(0.35).setFlipY(scale < 0);
    this.label.setText(`gravity = ${scale}`).setAlpha(active ? 1 : 0.4);
  }
}
