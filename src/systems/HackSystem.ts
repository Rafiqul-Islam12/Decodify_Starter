import Phaser from 'phaser';
import { DEPTH, GAME, SCENES } from '@/config/game';
import { bus } from '@/core/EventBus';
import { gameState } from '@/systems/GameState';
import { HackRegistry, gravityScaleAt, renderCode, type Hackable } from '@/systems/terminalLogic';
import type { GravityZone } from '@/entities/GravityZone';
import type { Terminal } from '@/entities/Terminal';
import type { GameScene } from '@/scenes/GameScene';

const REACH_X = 44;
const REACH_Y = 48;

/**
 * Everything "hack the game" in one place: the targets a terminal can rewrite,
 * the gravity zones, which terminal is in reach, and the glitch transition.
 */
export class HackSystem {
  private registry = new HackRegistry();
  private terminals: Terminal[] = [];
  private zones: GravityZone[] = [];
  private near?: Terminal;

  constructor(private scene: GameScene) {}

  addTarget(id: string, target: Hackable): void {
    this.registry.add(id, target);
  }

  addTerminal(terminal: Terminal): void {
    this.terminals.push(terminal);
  }

  addZone(zone: GravityZone): void {
    this.zones.push(zone);
  }

  /** Call once after the level is built: the terminals' values are the truth. */
  applyInitial(): void {
    for (const terminal of this.terminals) {
      const { target, prop } = terminal.session.config;
      this.registry.apply(target, prop, terminal.session.value);
    }
  }

  /** Per frame, before the player updates. */
  update(delta: number): void {
    const player = this.scene.player;
    const rects = this.zones.map((zone) => zone.rect);
    player.setGravityScale(gravityScaleAt(rects, player.body.center.x, player.body.center.y));
    for (const zone of this.zones) zone.update(delta);

    this.near = this.terminals.find(
      (t) => Math.abs(t.x - player.x) < REACH_X && Math.abs(t.y - 20 - player.y) < REACH_Y,
    );
    for (const terminal of this.terminals) terminal.setPrompt(terminal === this.near);
  }

  /** E pressed: open the overlay for the terminal in reach, pausing the game. */
  openNearest(): void {
    if (!this.near) return;
    bus.emit('sfx', { name: 'terminal' });
    this.scene.scene.pause();
    this.scene.scene.launch(SCENES.TERMINAL, { terminal: this.near });
    this.scene.scene.bringToTop(SCENES.TERMINAL);
    this.scene.scene.bringToTop(SCENES.FX);
  }

  /** The overlay chose an option: charge, rewrite the world, glitch. */
  commit(
    terminal: Terminal,
    index: number,
    viaText = false,
  ): 'ok' | 'unaffordable' | 'current' | 'invalid' {
    const result = terminal.session.select(index, gameState.coins);
    if (!result.ok) return result.reason;

    gameState.spendTokens(result.cost);
    gameState.stats.terminals += 1;
    const { target, prop, title } = terminal.session.config;
    this.registry.apply(target, prop, result.value);
    this.glitch();
    bus.emit('terminal:solved', {
      title,
      code: renderCode(terminal.session.config, result.value),
      cost: result.cost,
      viaText,
    });
    return 'ok';
  }

  /** The terminal in reach right now (for idle hints). */
  get nearTerminal(): Terminal | undefined {
    return this.near;
  }

  /** Cheapest unpaid option among the terminals ahead of `x` (Director: token shortfall). */
  tokensNeededAfter(x: number): number {
    let best = 0;
    for (const t of this.terminals) {
      if (t.x < x - 64) continue;
      const prices = t.session.config.options.map((_, i) => t.session.priceOf(i)).filter((p) => p > 0);
      if (prices.length === 0) continue;
      const cheapest = Math.min(...prices);
      best = best === 0 ? cheapest : Math.min(best, cheapest);
    }
    return best;
  }

  private glitch(): void {
    const scene = this.scene;
    scene.cameras.main.shake(260, 0.008);
    scene.cameras.main.flash(200, 56, 248, 255);
    bus.emit('sfx', { name: 'rewind' });

    for (let i = 0; i < 16; i++) {
      const slice = scene.add
        .rectangle(
          Phaser.Math.Between(0, GAME.WIDTH),
          Phaser.Math.Between(0, GAME.HEIGHT),
          Phaser.Math.Between(80, 420),
          Phaser.Math.Between(2, 14),
          Phaser.Utils.Array.GetRandom([0x38f8ff, 0xff3d9e, 0xffffff]),
          0.55,
        )
        .setScrollFactor(0)
        .setDepth(DEPTH.overlay)
        .setBlendMode(Phaser.BlendModes.ADD);
      scene.tweens.add({
        targets: slice,
        x: slice.x + Phaser.Math.Between(-90, 90),
        alpha: 0,
        delay: Phaser.Math.Between(0, 120),
        duration: Phaser.Math.Between(120, 300),
        ease: 'Stepped',
        onComplete: () => slice.destroy(),
      });
    }
  }
}
