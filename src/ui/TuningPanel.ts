import Phaser from 'phaser';
import { DEPTH, GAME, HUD_BAR_HEIGHT } from '@/config/game';
import {
  TUNING,
  TUNING_KEYS,
  TUNING_META,
  resetTuning,
  saveTuningOverrides,
} from '@/config/physics';
import { bus } from '@/core/EventBus';

/**
 * Live physics tuning panel. Toggle with `~`.
 *
 * This is the single most useful tool in the starter: you can dial in the jump
 * while playing, then copy the final numbers into src/config/physics.ts.
 *
 *   [ / ]  choose a value
 *   - / =  decrease / increase
 *   0      reset everything
 */
const PAD_X = 10;
const PAD_Y = 8;
const MARGIN = 6;

export class TuningPanel {
  private container: Phaser.GameObjects.Container;
  private bg: Phaser.GameObjects.Rectangle;
  private text: Phaser.GameObjects.Text;
  private index = 0;
  private open = false;

  constructor(private scene: Phaser.Scene) {
    // Compact and docked to the right edge, just under the HUD bar, so it
    // never hides the stats. It sizes itself to its text in refresh().
    this.bg = scene.add
      .rectangle(0, 0, 10, 10, 0x0b1220, 0.9)
      .setOrigin(0)
      .setStrokeStyle(1, 0x3a465a, 1);

    this.text = scene.add.text(PAD_X, PAD_Y, '', {
      fontFamily: GAME.MONO,
      fontSize: '11px',
      color: '#dbe7ff',
      lineSpacing: 2,
    });

    this.container = scene.add
      .container(0, 0, [this.bg, this.text])
      .setScrollFactor(0)
      .setDepth(DEPTH.overlay)
      .setVisible(false);

    scene.input.keyboard?.on('keydown', this.onKey);
    this.refresh();
  }

  toggle(): boolean {
    this.open = !this.open;
    this.container.setVisible(this.open);
    if (this.open) this.refresh();
    return this.open;
  }

  get isOpen(): boolean {
    return this.open;
  }

  destroy(): void {
    this.scene.input.keyboard?.off('keydown', this.onKey);
    this.container.destroy();
  }

  private onKey = (event: KeyboardEvent): void => {
    if (!this.open) return;

    if (event.code === 'BracketLeft') {
      this.index = (this.index + TUNING_KEYS.length - 1) % TUNING_KEYS.length;
      this.refresh();
    } else if (event.code === 'BracketRight') {
      this.index = (this.index + 1) % TUNING_KEYS.length;
      this.refresh();
    } else if (event.code === 'Minus' || event.code === 'Equal') {
      const key = TUNING_KEYS[this.index];
      const meta = TUNING_META[key];
      const direction = event.code === 'Equal' ? 1 : -1;
      const next = Phaser.Math.Clamp(TUNING[key] + meta.step * direction, meta.min, meta.max);
      // Round away floating point noise from fractional steps.
      TUNING[key] = meta.step < 1 ? Math.round(next * 100) / 100 : Math.round(next);
      saveTuningOverrides();
      bus.emit('tuning:changed', { key, value: TUNING[key] });
      this.refresh();
    } else if (event.code === 'Digit0') {
      resetTuning();
      this.refresh();
      bus.emit('tuning:changed', { key: 'all', value: 0 });
    }
  };

  private refresh(): void {
    const lines = ['TUNING   ~ to close', ''];

    TUNING_KEYS.forEach((key, i) => {
      const meta = TUNING_META[key];
      const marker = i === this.index ? '▶' : ' ';
      const name = meta.label.padEnd(18, ' ');
      const value = meta.step < 1 ? TUNING[key].toFixed(2) : Math.round(TUNING[key]).toString();
      lines.push(`${marker} ${name} ${value.padStart(6, ' ')}`);
    });

    lines.push('', '[ ] select  - = adjust  0 reset');
    this.text.setText(lines.join('\n'));

    // Fit the background to the text and keep the panel docked top-right.
    const width = Math.ceil(this.text.width) + PAD_X * 2;
    const height = Math.ceil(this.text.height) + PAD_Y * 2;
    this.bg.setSize(width, height);
    this.container.setPosition(GAME.WIDTH - width - MARGIN, HUD_BAR_HEIGHT + MARGIN);
  }
}
