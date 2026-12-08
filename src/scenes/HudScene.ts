import Phaser from 'phaser';
import { aiStatus } from '@/ai/client';
import { formatTime } from '@/ai/echo';
import { speak } from '@/ai/voice';
import { DEPTH, GAME, HUD_BAR_HEIGHT, SCENES } from '@/config/game';
import { TUNING } from '@/config/physics';
import { bus } from '@/core/EventBus';
import { TEX } from '@/core/textures';
import { getLevel } from '@/levels/worlds';
import { REWINDS_PER_LEVEL, gameState } from '@/systems/GameState';
import { ASSIST_SPEED, settings } from '@/systems/Settings';
import { TouchControls } from '@/ui/TouchControls';
import type { AiStatus, LineSource, Speaker } from '@/types';

// Two rows inside the HUD bar (HUD_BAR_HEIGHT); the ECHO box sits on the
// bottom edge over the floor tiles. Nothing else covers the play area.
const ROW1 = 20;
const ROW2 = 43;
const BAR_W = 110;
const DASH_BAR_W = 46;
const ECHO_H = 40;
const TYPE_MS = 22;
const HOLD_MS = 5200;

interface EchoLine {
  speaker: Speaker;
  text: string;
  source: LineSource;
  priority: boolean;
}

/**
 * Heads-up display, running as a parallel scene above the game.
 *
 * It listens to the event bus rather than reaching into GameScene. That keeps
 * the HUD replaceable: delete this file and the game still runs.
 */
export class HudScene extends Phaser.Scene {
  private coinsText!: Phaser.GameObjects.Text;
  private tokensLabel!: Phaser.GameObjects.Text;
  private timerText!: Phaser.GameObjects.Text;
  private deathsText!: Phaser.GameObjects.Text;
  private scoreText!: Phaser.GameObjects.Text;
  private integrityBar!: Phaser.GameObjects.Graphics;
  private integrityText!: Phaser.GameObjects.Text;
  private toast!: Phaser.GameObjects.Text;
  private dashText!: Phaser.GameObjects.Text;
  private dashBar!: Phaser.GameObjects.Graphics;
  private dashFill = 1;
  private rewindText!: Phaser.GameObjects.Text;
  private aiTag!: Phaser.GameObjects.Text;
  private assistTag!: Phaser.GameObjects.Text;
  private echoBox!: Phaser.GameObjects.Container;
  private echoFrame!: Phaser.GameObjects.Rectangle;
  private echoSpeaker!: Phaser.GameObjects.Text;
  private echoText!: Phaser.GameObjects.Text;
  private echoSource!: Phaser.GameObjects.Text;
  private echoCurrent?: EchoLine;
  private echoQueue?: EchoLine;
  private echoShown = 0;
  private echoHold = 0;
  private touch?: TouchControls;
  private unsubscribers: Array<() => void> = [];
  private levelId = '';

  constructor() {
    super(SCENES.HUD);
  }

  create(data: { levelId?: string }): void {
    this.levelId = data.levelId ?? gameState.currentLevelId;
    const level = getLevel(this.levelId);
    const mono = (x: number, y: number, size: number, color: string) =>
      this.add
        .text(x, y, '', { fontFamily: GAME.MONO, fontSize: `${size}px`, color })
        .setOrigin(0, 0.5)
        .setDepth(DEPTH.hud);

    this.add
      .rectangle(0, 0, GAME.WIDTH, HUD_BAR_HEIGHT, 0x0b1220, 0.72)
      .setOrigin(0)
      .setScrollFactor(0)
      .setDepth(DEPTH.hud - 1);
    this.add.rectangle(0, HUD_BAR_HEIGHT, GAME.WIDTH, 1, 0x38f8ff, 0.25).setOrigin(0).setDepth(DEPTH.hud);

    /* row 1: tokens, timer, deaths | title | integrity, pause */
    this.add.image(30, ROW1, TEX.coin).setScrollFactor(0).setDepth(DEPTH.hud);
    this.coinsText = this.add
      .text(48, ROW1, '', { fontFamily: GAME.FONT, fontSize: '18px', color: '#ffe9a8' })
      .setOrigin(0, 0.5)
      .setDepth(DEPTH.hud);
    this.tokensLabel = mono(72, ROW1 + 2, 11, '#b8a64a').setText('tokens');
    this.timerText = mono(150, ROW1, 14, '#dbe7ff');
    this.deathsText = mono(262, ROW1, 14, '#ff8ba5');

    const title = this.add
      .text(GAME.WIDTH / 2, 9, level?.name ?? '', {
        fontFamily: GAME.FONT,
        fontSize: '17px',
        color: '#ffffff',
      })
      .setOrigin(0.5, 0)
      .setDepth(DEPTH.hud)
      .setShadow(0, 2, '#00000088', 3);

    mono(GAME.WIDTH - 248, ROW1, 11, '#7ef2d0').setText('INTEGRITY');
    this.integrityBar = this.add.graphics().setDepth(DEPTH.hud);
    this.integrityText = mono(GAME.WIDTH - 172 + BAR_W + 6, ROW1, 11, '#7ef2d0').setOrigin(0, 0.5);

    this.add
      .text(GAME.WIDTH - 20, ROW1, '❚❚', { fontFamily: GAME.MONO, fontSize: '16px', color: '#ffffff' })
      .setOrigin(0.5)
      .setDepth(DEPTH.hud)
      .setInteractive({ useHandCursor: true })
      .on('pointerdown', () => this.pauseGame());

    /* row 2: dash cooldown, rewinds, score | assist | AI status */
    this.dashText = mono(18, ROW2, 11, '#ff7ac6').setText('SHIFT dash');
    this.dashBar = this.add.graphics().setDepth(DEPTH.hud);
    this.rewindText = mono(160, ROW2, 11, '#38f8ff');
    this.scoreText = mono(290, ROW2, 11, '#9fb4cc');
    this.assistTag = this.add
      .text(GAME.WIDTH / 2, ROW2, '', { fontFamily: GAME.MONO, fontSize: '11px', color: '#ffd166' })
      .setOrigin(0.5)
      .setDepth(DEPTH.hud);
    this.aiTag = this.add
      .text(GAME.WIDTH - 14, ROW2, '', { fontFamily: GAME.MONO, fontSize: '11px', color: '#9fb4cc' })
      .setOrigin(1, 0.5)
      .setDepth(DEPTH.hud);

    this.toast = this.add
      .text(GAME.WIDTH / 2, HUD_BAR_HEIGHT + 30, '', {
        fontFamily: GAME.FONT,
        fontSize: '16px',
        color: '#ffffff',
        backgroundColor: '#0b1220cc',
        padding: { x: 14, y: 8 },
        align: 'center',
        wordWrap: { width: 620 },
      })
      .setOrigin(0.5)
      .setDepth(DEPTH.hud)
      .setAlpha(0);

    const touch = typeof window !== 'undefined' && !!window.matchMedia?.('(pointer: coarse)').matches;
    this.createEchoBox(touch);

    this.refreshStats();
    this.setDash(true);
    this.setRewinds(gameState.rewinds);
    this.setAiStatus(aiStatus());
    this.refreshAssist();

    this.unsubscribers.push(
      bus.on('coins:changed', () => this.refreshStats()),
      bus.on('score:changed', () => this.refreshStats()),
      bus.on('lives:changed', () => this.refreshStats()),
      bus.on('toast', ({ text }) => this.showToast(text)),
      bus.on('hud:title-drop', () => title.setVisible(false)),
      bus.on('dash:changed', ({ ready }) => this.setDash(ready)),
      bus.on('rewind:changed', ({ charges }) => this.setRewinds(charges)),
      bus.on('ai:status', ({ status }) => this.setAiStatus(status)),
      bus.on('echo:say', (line) => this.queueEcho({ ...line, priority: !!line.priority })),
      bus.on('settings:changed', () => this.refreshAssist()),
    );

    if (level?.hint) {
      this.time.delayedCall(400, () => this.showToast(level.hint ?? ''));
    }

    if (touch) this.touch = new TouchControls(this);

    this.events.once('shutdown', () => {
      this.unsubscribers.forEach((off) => off());
      this.unsubscribers = [];
      this.touch?.destroy();
      this.touch = undefined;
    });
  }

  override update(_time: number, delta: number): void {
    this.timerText.setText(`T ${formatTime(gameState.attemptMs)}`);
    this.updateEcho(delta);
    this.drawDash(delta);
  }

  /* ---------------------------------------------------------------- stats */

  private refreshStats(): void {
    this.coinsText.setText(`${gameState.coins}`);
    this.tokensLabel.setX(this.coinsText.x + this.coinsText.width + 5);
    this.scoreText.setText(`SCORE ${gameState.score}`);
    this.deathsText.setText(`✖ ${gameState.stats.deaths}`);

    // Integrity = lives as a segmented bar; infinite in assist mode.
    const g = this.integrityBar.clear();
    const x0 = GAME.WIDTH - 172;
    const y0 = ROW1 - 5;
    g.fillStyle(0x0e1a26, 1).fillRect(x0, y0, BAR_W, 10);
    if (gameState.infiniteLives) {
      g.fillStyle(0x38f8ff, 0.9).fillRect(x0 + 1, y0 + 1, BAR_W - 2, 8);
      this.integrityText.setText('∞');
    } else {
      const seg = (BAR_W - 4) / 3;
      const colour = gameState.lives >= 3 ? 0x5bff9c : gameState.lives === 2 ? 0xffd166 : 0xff4d6d;
      for (let i = 0; i < 3; i++) {
        g.fillStyle(i < gameState.lives ? colour : 0x233243, 1).fillRect(x0 + 1 + i * (seg + 1), y0 + 1, seg, 8);
      }
      this.integrityText.setText(`${Math.round((gameState.lives / 3) * 100)}%`);
    }
    g.lineStyle(1, 0x7ef2d0, 0.5).strokeRect(x0, y0, BAR_W, 10);
  }

  private setDash(ready: boolean): void {
    this.dashText.setColor(ready ? '#ff7ac6' : '#6b4a5e');
    this.dashFill = ready ? 1 : 0;
  }

  /** The cooldown bar refills over dash + cooldown time (scaled by assist). */
  private drawDash(delta: number): void {
    if (this.dashFill < 1) {
      const speed = settings.assist ? ASSIST_SPEED : 1;
      this.dashFill = Math.min(0.98, this.dashFill + (delta * speed) / Math.max(1, TUNING.dashMs + TUNING.dashCooldownMs));
    }
    const x0 = 100;
    const g = this.dashBar.clear();
    g.fillStyle(0x2a1a26, 1).fillRect(x0, ROW2 - 3, DASH_BAR_W, 6);
    g.fillStyle(this.dashFill >= 1 ? 0xff7ac6 : 0x8a4a6e, 1).fillRect(x0, ROW2 - 3, DASH_BAR_W * this.dashFill, 6);
  }

  private setRewinds(charges: number): void {
    const filled = '◆'.repeat(Math.max(0, charges));
    const empty = '◇'.repeat(Math.max(0, REWINDS_PER_LEVEL - charges));
    this.rewindText.setText(`X rewind ${filled}${empty}`).setColor(charges > 0 ? '#38f8ff' : '#4a6470');
  }

  private setAiStatus(status: AiStatus): void {
    const label =
      status === 'online' ? 'ECHO: online' : status === 'offline' ? 'ECHO: offline cache' : 'ECHO: connecting…';
    const colour = status === 'online' ? '#5bff9c' : status === 'offline' ? '#ffd166' : '#7d95ab';
    this.aiTag.setText(label).setColor(colour);
  }

  private refreshAssist(): void {
    this.assistTag.setText(settings.assist ? `ASSIST ${ASSIST_SPEED}x · ∞ lives` : '');
    this.refreshStats();
  }

  /* ------------------------------------------------------------- ECHO box */

  private createEchoBox(touch: boolean): void {
    const width = touch ? 470 : 600;
    const x = (GAME.WIDTH - width) / 2;
    const y = GAME.HEIGHT - ECHO_H - 8;
    this.echoFrame = this.add
      .rectangle(0, 0, width, ECHO_H, 0x04101a, 0.86)
      .setOrigin(0)
      .setStrokeStyle(1, 0x38f8ff, 0.7);
    this.echoSpeaker = this.add.text(10, ECHO_H / 2, 'ECHO>', {
      fontFamily: GAME.MONO,
      fontSize: '12px',
      fontStyle: 'bold',
      color: '#38f8ff',
    }).setOrigin(0, 0.5);
    this.echoText = this.add.text(72, ECHO_H / 2, '', {
      fontFamily: GAME.MONO,
      fontSize: '12px',
      color: '#dbe7ff',
      wordWrap: { width: width - 120 },
      lineSpacing: 1,
    }).setOrigin(0, 0.5);
    this.echoSource = this.add.text(width - 8, ECHO_H - 4, '', {
      fontFamily: GAME.MONO,
      fontSize: '9px',
      color: '#4a6a80',
    }).setOrigin(1, 1);
    this.echoBox = this.add
      .container(x, y, [this.echoFrame, this.echoSpeaker, this.echoText, this.echoSource])
      .setDepth(DEPTH.hud)
      .setAlpha(0);
  }

  private queueEcho(line: EchoLine): void {
    const busy = this.echoCurrent && this.echoShown < this.echoCurrent.text.length;
    if (busy && !line.priority && this.echoCurrent?.priority) {
      this.echoQueue = line;
      return;
    }
    this.startEcho(line);
  }

  private startEcho(line: EchoLine): void {
    this.echoCurrent = line;
    this.echoShown = 0;
    this.echoHold = 0;
    const boss = line.speaker === 'CORRUPTOR';
    this.echoSpeaker.setText(boss ? 'CORRUPTOR>' : 'ECHO>').setColor(boss ? '#ff3d6e' : '#38f8ff');
    this.echoText.setX(boss ? 100 : 62).setColor(boss ? '#ffb3c4' : '#dbe7ff').setText('');
    this.echoFrame.setStrokeStyle(1, boss ? 0xff3d6e : 0x38f8ff, 0.8);
    this.echoSource.setText(line.source === 'ai' ? 'model' : line.source === 'cache' ? 'cache' : 'local');
    this.tweens.killTweensOf(this.echoBox);
    this.echoBox.setAlpha(1);
    speak(line.text, line.speaker);
  }

  private updateEcho(delta: number): void {
    const line = this.echoCurrent;
    if (!line) return;
    if (this.echoShown < line.text.length) {
      this.echoShown = Math.min(line.text.length, this.echoShown + delta / TYPE_MS);
      const shown = line.text.slice(0, Math.floor(this.echoShown));
      this.echoText.setText(shown + (this.echoShown < line.text.length ? '▌' : ''));
      return;
    }
    this.echoHold += delta;
    if (this.echoQueue && this.echoHold > 900) {
      const next = this.echoQueue;
      this.echoQueue = undefined;
      this.startEcho(next);
      return;
    }
    if (this.echoHold > HOLD_MS && this.echoBox.alpha === 1) {
      this.tweens.add({ targets: this.echoBox, alpha: 0, duration: 500 });
      this.echoCurrent = undefined;
    }
  }

  /* ---------------------------------------------------------------- misc */

  private showToast(text: string): void {
    this.tweens.killTweensOf(this.toast);
    this.toast.setText(text).setAlpha(0);
    if (!text) return;

    this.tweens.add({
      targets: this.toast,
      alpha: 1,
      duration: 180,
      onComplete: () => {
        this.time.delayedCall(4200, () => {
          this.tweens.add({ targets: this.toast, alpha: 0, duration: 400 });
        });
      },
    });
  }

  private pauseGame(): void {
    if (this.scene.isPaused(SCENES.GAME) || !this.scene.isActive(SCENES.GAME)) return;
    this.scene.pause(SCENES.GAME);
    this.scene.launch(SCENES.PAUSE, { levelId: this.levelId });
    this.scene.bringToTop(SCENES.PAUSE);
    this.scene.bringToTop(SCENES.FX);
  }
}
