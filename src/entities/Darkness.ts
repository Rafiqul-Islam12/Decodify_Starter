import Phaser from 'phaser';
import { DEPTH, GAME } from '@/config/game';
import type { Hackable, HackValue } from '@/systems/terminalLogic';
import type { GameScene } from '@/scenes/GameScene';

/**
 * Lights out, except for a circle around Patch. One oversized black texture
 * with a soft hole follows the player, so nothing is redrawn per frame.
 *
 * `from`/`to` (px) limit the dark to part of a level. A terminal can rewrite
 * `radius`.
 */
export class Darkness extends Phaser.GameObjects.Image implements Hackable {
  private baseRadius: number;

  constructor(scene: GameScene, radius: number, from = -Infinity, to = Infinity) {
    const base = Math.max(80, radius);
    const key = `darkness-${base}`;
    if (!scene.textures.exists(key)) {
      const width = GAME.WIDTH * 2;
      const height = GAME.HEIGHT * 2;
      const canvas = scene.textures.createCanvas(key, width, height)!;
      const ctx = canvas.getContext();
      const hole = ctx.createRadialGradient(
        width / 2,
        height / 2,
        base * 0.55,
        width / 2,
        height / 2,
        base,
      );
      hole.addColorStop(0, 'rgba(2,3,8,0)');
      hole.addColorStop(1, 'rgba(2,3,8,0.97)');
      ctx.fillStyle = hole;
      ctx.fillRect(0, 0, width, height);
      canvas.refresh();
    }
    super(scene, 0, 0, key);
    this.baseRadius = base;
    scene.add.existing(this);
    this.setDepth(DEPTH.overlay - 1).setAlpha(0);

    scene.addTicker(() => {
      const { x, y } = scene.player;
      this.setPosition(x, y);
      const inside = x >= from && x <= to;
      this.setAlpha(Phaser.Math.Linear(this.alpha, inside ? 1 : 0, 0.12));
    });
  }

  applyHack(prop: string, value: HackValue): boolean {
    if (prop !== 'radius' || typeof value !== 'number') return false;
    // Never shrink below the drawn size: the texture must keep covering the screen.
    this.setScale(Math.max(1, value / this.baseRadius));
    return true;
  }
}
