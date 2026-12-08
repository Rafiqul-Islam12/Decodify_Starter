import Phaser from 'phaser';
import { DEPTH, GAME } from '@/config/game';
import { TEX } from '@/core/textures';
import { assist } from '@/ai/director';
import { LeakModel } from '@/systems/hazardLogic';
import type { Hackable, HackValue } from '@/systems/terminalLogic';
import type { GameScene } from '@/scenes/GameScene';

const GOO = 0x9dff3a;

/**
 * MemoryLeak: glowing goo that rises across the whole level and kills on
 * touch. A terminal can rewrite its `speed` (px/s).
 *
 * `y` is the tile row where the surface starts.
 */
export class MemoryLeak implements Hackable {
  /** The lethal part; lives in `scene.groups.lethal`. */
  readonly pool: Phaser.GameObjects.Rectangle;
  private model: LeakModel;
  private crest: Phaser.GameObjects.Rectangle;
  private bubbles: Phaser.GameObjects.Particles.ParticleEmitter;
  private elapsed = 0;

  constructor(scene: GameScene, y: number, speed: number, delayMs: number, triggerX = 0) {
    const width = scene.level.widthPx;
    // Tall enough to still reach the floor once it has risen to the top.
    const height = scene.level.heightPx + GAME.HEIGHT;
    const surface = y - GAME.TILE_SIZE / 2;
    this.model = new LeakModel(surface, speed, delayMs);

    this.pool = scene.add
      .rectangle(width / 2, surface + height / 2, width, height, GOO, 0.55)
      .setDepth(DEPTH.effects - 2);
    scene.physics.add.existing(this.pool);
    scene.groups.lethal.add(this.pool);
    this.pool.setData('cause', 'goo');
    const body = this.pool.body as Phaser.Physics.Arcade.Body;
    body.setAllowGravity(false);
    body.setImmovable(true);

    this.crest = scene.add
      .rectangle(width / 2, surface, width, 10, 0xeaffb0, 0.9)
      .setDepth(DEPTH.effects - 1)
      .setBlendMode(Phaser.BlendModes.ADD);
    this.bubbles = scene.add
      .particles(0, surface, TEX.particle, {
        x: { min: 0, max: width },
        speedY: { min: -50, max: -15 },
        lifespan: 800,
        frequency: 60,
        scale: { start: 1, end: 0 },
        alpha: { start: 0.9, end: 0 },
        tint: GOO,
      })
      .setDepth(DEPTH.effects - 1);

    // With a `triggerX`, the goo stays put until Patch first passes that column.
    let armed = false;
    scene.addTicker((delta) => {
      armed ||= scene.player.x >= triggerX;
      // The Glitch Director can slow the goo (never below 0.6x).
      this.update(armed ? delta * assist.gooScale : 0);
    });
    // Feet are ~12 px below Patch's centre; keep a little extra room.
    scene.addLethalProbe((_x, y) => y + 36 >= this.model.surface);
    scene.addRespawnHook((_x, respawnY) => {
      this.model.pushBack(respawnY);
      this.update(0);
    });
  }

  applyHack(prop: string, value: HackValue): boolean {
    if (prop !== 'speed' || typeof value !== 'number') return false;
    this.model.speed = value;
    return true;
  }

  private update(delta: number): void {
    this.elapsed += delta;
    this.model.update(delta);
    const { surface } = this.model;
    this.pool.y = surface + this.pool.height / 2;
    this.crest.y = surface;
    this.crest.setAlpha(0.7 + 0.25 * Math.sin(this.elapsed / 160));
    this.bubbles.y = surface;
  }
}
