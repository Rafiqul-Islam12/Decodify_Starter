import Phaser from 'phaser';
import { DEPTH, GAME } from '@/config/game';
import { laserPhase, sweepOffset } from '@/systems/hazardLogic';
import type { Hackable, HackValue } from '@/systems/terminalLogic';
import type { GameScene } from '@/scenes/GameScene';

export interface FirewallOptions {
  /** 'v' = vertical beam going down, 'h' = horizontal beam going right. */
  dir: 'v' | 'h';
  /** Beam length in tiles. */
  length: number;
  /** Blink timing; offMs 0 means always on. */
  onMs: number;
  offMs: number;
  /** Shift the blink cycle so neighbouring lasers alternate. */
  offsetMs: number;
  /** Sweep distance in tiles, perpendicular to the beam (0 = fixed). */
  sweep: number;
  /** Sweep speed, px/s. */
  speed: number;
}

const THICKNESS = 8;
const WARN_MS = 450;
const RED = 0xff2d55;

/**
 * Firewall: a laser that is fixed, blinks, or sweeps. Touching a live beam
 * kills. A terminal can rewrite its `enabled` flag.
 *
 * `x, y` is the first tile of the beam.
 */
export class Firewall implements Hackable {
  /** The lethal part; lives in `scene.groups.lethal`. */
  readonly beam: Phaser.GameObjects.Rectangle;
  private glow: Phaser.GameObjects.Rectangle;
  private emitters: Phaser.GameObjects.Rectangle[];
  private enabled = true;
  private elapsed = 0;
  private baseX: number;
  private baseY: number;

  constructor(
    scene: GameScene,
    x: number,
    y: number,
    private options: FirewallOptions,
  ) {
    const size = GAME.TILE_SIZE;
    const vertical = options.dir === 'v';
    const length = Math.max(1, options.length) * size;
    this.baseX = vertical ? x : x - size / 2 + length / 2;
    this.baseY = vertical ? y - size / 2 + length / 2 : y;
    const w = vertical ? THICKNESS : length;
    const h = vertical ? length : THICKNESS;

    this.glow = scene.add
      .rectangle(this.baseX, this.baseY, w + (vertical ? 12 : 0), h + (vertical ? 0 : 12), RED, 0.25)
      .setDepth(DEPTH.hazards)
      .setBlendMode(Phaser.BlendModes.ADD);
    this.beam = scene.add.rectangle(this.baseX, this.baseY, w, h, RED, 1).setDepth(DEPTH.hazards + 1);
    scene.physics.add.existing(this.beam);
    scene.groups.lethal.add(this.beam);
    this.beam.setData('cause', 'laser');
    const body = this.beam.body as Phaser.Physics.Arcade.Body;
    body.setAllowGravity(false);
    body.setImmovable(true);

    this.emitters = [-1, 1].map((end) =>
      scene.add
        .rectangle(0, 0, 18, 10, 0x2a0d14)
        .setStrokeStyle(2, RED, 1)
        .setAngle(vertical ? 0 : 90)
        .setData('end', end)
        .setDepth(DEPTH.hazards + 2),
    );

    scene.addTicker((delta) => this.update(delta));
    this.update(0);
  }

  applyHack(prop: string, value: HackValue): boolean {
    if (prop !== 'enabled' || typeof value !== 'boolean') return false;
    this.enabled = value;
    this.update(0);
    return true;
  }

  private update(delta: number): void {
    this.elapsed += delta;
    const { onMs, offMs, offsetMs, sweep, speed, dir } = this.options;
    const vertical = dir === 'v';

    const shift = sweepOffset((this.elapsed * speed) / 1000, sweep * GAME.TILE_SIZE);
    const x = this.baseX + (vertical ? shift : 0);
    const y = this.baseY + (vertical ? 0 : shift);
    this.beam.setPosition(x, y);
    this.glow.setPosition(x, y);
    for (const emitter of this.emitters) {
      const end = emitter.getData('end') as number;
      emitter.setPosition(
        x + (vertical ? 0 : (end * this.beam.width) / 2),
        y + (vertical ? (end * this.beam.height) / 2 : 0),
      );
    }

    const phase = this.enabled
      ? laserPhase(this.elapsed + offsetMs, onMs, offMs, WARN_MS)
      : 'off';
    const live = phase === 'on';
    (this.beam.body as Phaser.Physics.Arcade.Body).enable = live;

    const flicker = Math.floor(this.elapsed / 60) % 2;
    this.beam.setAlpha(live ? 0.85 + 0.15 * flicker : phase === 'warn' ? 0.25 * flicker : 0.06);
    this.glow.setAlpha(live ? 0.25 + 0.1 * flicker : 0);
    for (const emitter of this.emitters) emitter.setStrokeStyle(2, this.enabled ? RED : 0x4a6470, 1);
  }
}
