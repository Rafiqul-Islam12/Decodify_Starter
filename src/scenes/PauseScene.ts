import Phaser from 'phaser';
import { voiceSupported, stopSpeaking } from '@/ai/voice';
import { DEPTH, GAME, SCENES } from '@/config/game';
import { synth } from '@/core/audio';
import { bus } from '@/core/EventBus';
import { loadCrtEnabled, saveCrtEnabled } from '@/core/fx';
import { Button } from '@/ui/Button';
import { input } from '@/systems/InputManager';
import { EXPLOITS, historyLine } from '@/systems/exploits';
import { save } from '@/systems/SaveManager';
import { ASSIST_SPEED, settings } from '@/systems/Settings';

interface Toggle {
  label: () => string;
  run: (dir: number) => void;
  button: Button;
}

/**
 * Pause overlay. Runs above the frozen game scene.
 *
 * Left: resume / restart / quit. Right: assist mode, volume, CRT and the ECHO
 * voice. Bottom: ~/.bash_history (hidden commands found so far).
 * Keyboard: ↑/↓ choose, ENTER or ←/→ change, ESC/P resume, R restart, Q quit.
 */
export class PauseScene extends Phaser.Scene {
  private levelId = '1-1';
  private items: Toggle[] = [];
  private focus = 0;

  constructor() {
    super(SCENES.PAUSE);
  }

  create(data: { levelId?: string }): void {
    this.levelId = data.levelId ?? '1-1';
    this.items = [];
    this.focus = 0;
    input.clearTransient();

    this.add
      .rectangle(0, 0, GAME.WIDTH, GAME.HEIGHT, 0x05080d, 0.78)
      .setOrigin(0)
      .setScrollFactor(0)
      .setDepth(DEPTH.overlay - 1);

    this.add
      .text(GAME.WIDTH / 2, 64, 'PAUSED', {
        fontFamily: GAME.FONT,
        fontSize: '46px',
        fontStyle: 'bold',
        color: '#ffffff',
        stroke: '#0b1220',
        strokeThickness: 8,
      })
      .setOrigin(0.5)
      .setDepth(DEPTH.overlay);

    const leftX = GAME.WIDTH / 2 - 150;
    const rightX = GAME.WIDTH / 2 + 150;
    const add = (x: number, y: number, label: () => string, run: (dir: number) => void, primary = false) => {
      const button = new Button(this, x, y, label(), {
        width: 270,
        height: 40,
        primary,
        onClick: () => {
          run(1);
          this.refresh();
        },
      });
      button.setDepth(DEPTH.overlay);
      this.items.push({ label, run, button });
    };

    add(leftX, 140, () => 'Resume', () => this.resume(), true);
    add(leftX, 192, () => 'Restart level', () => this.restart());
    add(leftX, 244, () => 'Quit to level select', () => this.quit());

    add(rightX, 140, () => `Assist: ${settings.assist ? `ON (${ASSIST_SPEED}x, ∞ lives)` : 'OFF'}`, () =>
      settings.set('assist', !settings.assist),
    );
    add(rightX, 192, () => `Volume: ${'█'.repeat(Math.round(settings.volume * 10)).padEnd(10, '░')}`, (dir) => {
      const next = Math.round((settings.volume + (dir >= 0 ? 0.1 : -0.1)) * 10) / 10;
      // Clicking past 100% wraps to 0, so a mouse can reach every level.
      const value = next > 1.001 ? 0 : Math.max(0, next);
      settings.set('volume', value);
      synth.setVolume(value);
    });
    add(rightX, 244, () => `CRT scanlines: ${loadCrtEnabled() ? 'ON' : 'OFF'}`, () => {
      saveCrtEnabled(!loadCrtEnabled());
      bus.emit('settings:changed', { key: 'crt' });
    });
    add(
      rightX,
      296,
      () => `ECHO voice: ${voiceSupported() ? (settings.voice ? 'ON' : 'OFF') : 'unsupported'}`,
      () => {
        if (!voiceSupported()) return;
        settings.set('voice', !settings.voice);
        if (!settings.voice) stopSpeaking();
      },
    );
    add(rightX, 348, () => `Best-run ghost: ${settings.ghost ? 'ON' : 'OFF'}`, () =>
      settings.set('ghost', !settings.ghost),
    );

    this.add
      .text(leftX, 300, 'Assist slows the game to 0.7x and\ngives infinite lives. Assisted\nclears do not save best times.', {
        fontFamily: GAME.MONO,
        fontSize: '11px',
        color: '#7d95ab',
        align: 'center',
        lineSpacing: 3,
      })
      .setOrigin(0.5, 0)
      .setDepth(DEPTH.overlay);

    const history = EXPLOITS.map((e, i) => `  ${i + 1}  ${historyLine(e.id, (f) => save.hasFragment(f))}`);
    this.add
      .text(GAME.WIDTH / 2, 404, ['$ cat ~/.bash_history', ...history].join('\n'), {
        fontFamily: GAME.MONO,
        fontSize: '13px',
        color: '#ffd700',
        lineSpacing: 3,
        backgroundColor: '#0b1220cc',
        padding: { x: 14, y: 8 },
      })
      .setOrigin(0.5, 0)
      .setDepth(DEPTH.overlay);

    this.add
      .text(GAME.WIDTH / 2, GAME.HEIGHT - 18, '↑ ↓ choose   ENTER / ← → change   ESC / P resume   R restart   Q quit', {
        fontFamily: GAME.MONO,
        fontSize: '12px',
        color: '#c9d6e8',
      })
      .setOrigin(0.5)
      .setDepth(DEPTH.overlay);

    this.refresh();

    const keys = this.input.keyboard;
    keys?.on('keydown-ESC', () => this.resume());
    keys?.on('keydown-P', () => this.resume());
    keys?.on('keydown-R', () => this.restart());
    keys?.on('keydown-Q', () => this.quit());
    keys?.on('keydown-UP', () => this.move(-1));
    keys?.on('keydown-DOWN', () => this.move(1));
    keys?.on('keydown-W', () => this.move(-1));
    keys?.on('keydown-S', () => this.move(1));
    keys?.on('keydown-ENTER', () => this.activate(1));
    keys?.on('keydown-SPACE', () => this.activate(1));
    keys?.on('keydown-RIGHT', () => this.activate(1));
    keys?.on('keydown-LEFT', () => this.activate(-1));
  }

  private move(delta: number): void {
    this.focus = (this.focus + delta + this.items.length) % this.items.length;
    this.refresh();
  }

  private activate(dir: number): void {
    const item = this.items[this.focus];
    if (!item) return;
    // ←/→ only change settings; they never resume or quit by accident.
    if (this.focus < 3 && dir < 0) return;
    item.run(dir);
    this.refresh();
  }

  private refresh(): void {
    if (!this.sys.isActive()) return;
    this.items.forEach((item, i) => {
      item.button.setLabel(item.label());
      item.button.setSelected(i === this.focus);
    });
  }

  private resume(): void {
    this.scene.resume(SCENES.GAME);
    this.scene.stop();
  }

  private restart(): void {
    const manager = this.scene.manager;
    manager.stop(SCENES.PAUSE);
    manager.stop(SCENES.HUD);
    manager.stop(SCENES.GAME);
    manager.start(SCENES.GAME, { levelId: this.levelId });
  }

  private quit(): void {
    const manager = this.scene.manager;
    manager.stop(SCENES.PAUSE);
    manager.stop(SCENES.HUD);
    manager.stop(SCENES.GAME);
    manager.start(SCENES.LEVEL_SELECT);
  }
}
