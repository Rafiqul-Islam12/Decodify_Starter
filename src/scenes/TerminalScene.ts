import Phaser from 'phaser';
import { DEPTH, GAME, SCENES } from '@/config/game';
import { bus } from '@/core/EventBus';
import { gameState } from '@/systems/GameState';
import { input } from '@/systems/InputManager';
import { renderCode } from '@/systems/terminalLogic';
import type { Terminal } from '@/entities/Terminal';
import type { GameScene } from '@/scenes/GameScene';

const PANEL_W = 640;
const ROW_H = 38;
const SHORT_MESSAGE = 'Not enough tokens. Press R to restart.';

/**
 * The Patch Terminal window. The game is paused underneath; picking a value
 * "compiles" it and drops straight back into the changed world.
 */
export class TerminalScene extends Phaser.Scene {
  private terminal!: Terminal;
  private selected = 0;
  private rows: Phaser.GameObjects.Text[] = [];
  private message!: Phaser.GameObjects.Text;

  constructor() {
    super(SCENES.TERMINAL);
  }

  create(data: { terminal: Terminal }): void {
    this.terminal = data.terminal;
    this.rows = [];
    const { config, current } = this.terminal.session;
    this.selected = (current + 1) % config.options.length;

    const height = 190 + config.options.length * ROW_H;
    const left = (GAME.WIDTH - PANEL_W) / 2;
    const top = (GAME.HEIGHT - height) / 2;

    // Interactive backdrop so clicks never reach the scenes underneath.
    this.add
      .rectangle(0, 0, GAME.WIDTH, GAME.HEIGHT, 0x02050a, 0.7)
      .setOrigin(0)
      .setInteractive();
    this.add
      .rectangle(left, top, PANEL_W, height, 0x07111c, 0.97)
      .setOrigin(0)
      .setStrokeStyle(2, 0x38f8ff, 1);
    this.add.rectangle(left, top, PANEL_W, 30, 0x0e2a3c, 1).setOrigin(0);

    this.mono(left + 14, top + 15, `patch@decodify:~/${config.title}`, 13, '#9ff6ff').setOrigin(0, 0.5);
    this.mono(left + PANEL_W - 14, top + 15, `${gameState.coins} code tokens`, 13, '#ffe14d').setOrigin(
      1,
      0.5,
    );

    this.mono(left + 24, top + 46, '// running now', 12, '#5a7a8c');
    this.mono(left + 24, top + 66, renderCode(config, this.terminal.session.value), 20, '#ff7a99');
    this.mono(left + 24, top + 106, '// rewrite it as', 12, '#5a7a8c');

    config.options.forEach((option, i) => {
      const row = this.mono(left + 24, top + 128 + i * ROW_H, '', 16, '#dbe7ff')
        .setPadding(6, 5, 6, 5)
        .setFixedSize(PANEL_W - 48, ROW_H - 6)
        .setInteractive({ useHandCursor: true });
      row.on('pointerover', () => this.select(i));
      row.on('pointerdown', () => {
        this.select(i);
        this.compile();
      });
      this.rows.push(row);
    });

    this.message = this.mono(left + 24, top + height - 46, '', 13, '#ff8a8a');
    this.mono(left + 24, top + height - 22, '↑ ↓ select    ENTER compile    ESC close', 12, '#7d95ab');

    this.select(this.selected);

    const keys = this.input.keyboard;
    keys?.on('keydown-UP', () => this.select(this.selected - 1));
    keys?.on('keydown-W', () => this.select(this.selected - 1));
    keys?.on('keydown-DOWN', () => this.select(this.selected + 1));
    keys?.on('keydown-S', () => this.select(this.selected + 1));
    keys?.on('keydown-ENTER', () => this.compile());
    keys?.on('keydown-SPACE', () => this.compile());
    keys?.on('keydown-ESC', () => this.close());
    keys?.on('keydown-E', () => this.close());
    keys?.on('keydown-R', () => {
      if (this.isShort()) this.restartLevel();
    });
  }

  private mono(x: number, y: number, text: string, size: number, color: string): Phaser.GameObjects.Text {
    return this.add
      .text(x, y, text, { fontFamily: GAME.MONO, fontSize: `${size}px`, color })
      .setDepth(DEPTH.overlay);
  }

  private select(index: number): void {
    const { config, current } = this.terminal.session;
    const count = config.options.length;
    this.selected = (index + count) % count;

    this.rows.forEach((row, i) => {
      const option = config.options[i];
      const price = this.terminal.session.priceOf(i);
      const tag = i === current ? 'running' : price > 0 ? `${price} tokens` : 'free';
      const code = `${i === this.selected ? '>' : ' '} ${renderCode(config, option.value)}`;
      const note = option.note ? `  // ${option.note}` : '';
      row.setText(`${(code + note).padEnd(46, ' ')} [${tag}]`);
      row.setBackgroundColor(i === this.selected ? '#12435c' : '#0a1826');
      row.setColor(i === current ? '#6d8496' : price > gameState.coins ? '#c98a8a' : '#e8fbff');
    });
    this.message.setText(this.isShort() ? SHORT_MESSAGE : '');
  }

  private compile(): void {
    const scene = this.scene.get(SCENES.GAME) as GameScene;
    const outcome = scene.hack.commit(this.terminal, this.selected);
    if (outcome === 'ok') {
      this.close();
      return;
    }
    bus.emit('sfx', { name: 'denied' });
    this.message.setText(
      outcome === 'unaffordable' ? SHORT_MESSAGE : 'note: that line is already running.',
    );
  }

  /** The highlighted option costs more than Patch is carrying. */
  private isShort(): boolean {
    return this.terminal.session.priceOf(this.selected) > gameState.coins;
  }

  /** Restarting refunds the wallet and puts the level's tokens back. */
  private restartLevel(): void {
    const game = this.scene.get(SCENES.GAME) as GameScene;
    this.scene.start(SCENES.GAME, { levelId: game.levelDef.id });
  }

  private close(): void {
    input.clearTransient();
    this.scene.resume(SCENES.GAME);
    this.scene.stop();
  }
}
