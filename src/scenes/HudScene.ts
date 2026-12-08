import Phaser from 'phaser';
import { DEPTH, GAME, HUD_BAR_HEIGHT, SCENES } from '@/config/game';
import { bus } from '@/core/EventBus';
import { TEX } from '@/core/textures';
import { getLevel } from '@/levels/worlds';
import { REWINDS_PER_LEVEL, gameState } from '@/systems/GameState';
import { TouchControls } from '@/ui/TouchControls';

// Two rows inside the HUD bar (HUD_BAR_HEIGHT); nothing else covers the play area.
const ROW1 = 20;
const ROW2 = 43;

/**
 * Heads-up display, running as a parallel scene above the game.
 *
 * It listens to the event bus rather than reaching into GameScene. That keeps
 * the HUD replaceable: delete this file and the game still runs.
 */
export class HudScene extends Phaser.Scene {
  private coinsText!: Phaser.GameObjects.Text;
  private tokensLabel!: Phaser.GameObjects.Text;
  private scoreText!: Phaser.GameObjects.Text;
  private livesText!: Phaser.GameObjects.Text;
  private toast!: Phaser.GameObjects.Text;
  private dashText!: Phaser.GameObjects.Text;
  private rewindText!: Phaser.GameObjects.Text;
  private touch?: TouchControls;
  private unsubscribers: Array<() => void> = [];
  private levelId = '';

  constructor() {
    super(SCENES.HUD);
  }

  create(data: { levelId?: string }): void {
    this.levelId = data.levelId ?? gameState.currentLevelId;
    const level = getLevel(this.levelId);

    this.add
      .rectangle(0, 0, GAME.WIDTH, HUD_BAR_HEIGHT, 0x0b1220, 0.7)
      .setOrigin(0)
      .setScrollFactor(0)
      .setDepth(DEPTH.hud - 1);

    this.add.image(30, ROW1, TEX.coin).setScrollFactor(0).setDepth(DEPTH.hud);

    this.coinsText = this.add
      .text(48, ROW1, '', { fontFamily: GAME.FONT, fontSize: '18px', color: '#ffe9a8' })
      .setOrigin(0, 0.5)
      .setDepth(DEPTH.hud);

    this.tokensLabel = this.add
      .text(72, ROW1 + 2, 'tokens', { fontFamily: GAME.MONO, fontSize: '11px', color: '#b8a64a' })
      .setOrigin(0, 0.5)
      .setDepth(DEPTH.hud);

    this.scoreText = this.add
      .text(160, ROW1, '', { fontFamily: GAME.MONO, fontSize: '14px', color: '#dbe7ff' })
      .setOrigin(0, 0.5)
      .setDepth(DEPTH.hud);

    const title = this.add
      .text(GAME.WIDTH / 2, 9, level?.name ?? '', {
        fontFamily: GAME.FONT,
        fontSize: '17px',
        color: '#ffffff',
      })
      .setOrigin(0.5, 0)
      .setDepth(DEPTH.hud)
      .setShadow(0, 2, '#00000088', 3);

    this.livesText = this.add
      .text(GAME.WIDTH - 62, ROW1, '', { fontFamily: GAME.FONT, fontSize: '20px', color: '#ff8ba5' })
      .setOrigin(1, 0.5)
      .setDepth(DEPTH.hud);

    this.add
      .text(GAME.WIDTH - 24, ROW1, '❚❚', {
        fontFamily: GAME.MONO,
        fontSize: '16px',
        color: '#ffffff',
      })
      .setOrigin(0.5)
      .setDepth(DEPTH.hud)
      .setInteractive({ useHandCursor: true })
      .on('pointerdown', () => this.pauseGame());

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

    this.refreshStats();

    // Ability row (second line of the bar): dash readiness and rewind charges.
    this.dashText = this.add
      .text(18, ROW2, '', { fontFamily: GAME.MONO, fontSize: '11px', color: '#ff7ac6' })
      .setOrigin(0, 0.5)
      .setDepth(DEPTH.hud);
    this.rewindText = this.add
      .text(160, ROW2, '', { fontFamily: GAME.MONO, fontSize: '11px', color: '#38f8ff' })
      .setOrigin(0, 0.5)
      .setDepth(DEPTH.hud);
    this.setDash(true);
    this.setRewinds(gameState.rewinds);

    this.unsubscribers.push(
      bus.on('coins:changed', () => this.refreshStats()),
      bus.on('score:changed', () => this.refreshStats()),
      bus.on('lives:changed', () => this.refreshStats()),
      bus.on('toast', ({ text }) => this.showToast(text)),
      bus.on('hud:title-drop', () => title.setVisible(false)),
      bus.on('dash:changed', ({ ready }) => this.setDash(ready)),
      bus.on('rewind:changed', ({ charges }) => this.setRewinds(charges)),
    );

    if (level?.hint) {
      this.time.delayedCall(400, () => this.showToast(level.hint ?? ''));
    }

    if (typeof window !== 'undefined' && window.matchMedia?.('(pointer: coarse)').matches) {
      this.touch = new TouchControls(this);
    }

    this.events.once('shutdown', () => {
      this.unsubscribers.forEach((off) => off());
      this.unsubscribers = [];
      this.touch?.destroy();
      this.touch = undefined;
    });
  }

  private refreshStats(): void {
    this.coinsText.setText(`${gameState.coins}`);
    this.tokensLabel.setX(this.coinsText.x + this.coinsText.width + 5);
    this.scoreText.setText(`SCORE ${gameState.score}`);
    const filled = '♥'.repeat(gameState.lives);
    const empty = '♡'.repeat(Math.max(0, 3 - gameState.lives));
    this.livesText.setText(filled + empty);
  }

  private setDash(ready: boolean): void {
    this.dashText
      .setText(ready ? 'SHIFT dash ▮' : 'SHIFT dash ▯')
      .setColor(ready ? '#ff7ac6' : '#6b4a5e');
  }

  private setRewinds(charges: number): void {
    const filled = '◆'.repeat(Math.max(0, charges));
    const empty = '◇'.repeat(Math.max(0, REWINDS_PER_LEVEL - charges));
    this.rewindText.setText(`X rewind ${filled}${empty}`).setColor(charges > 0 ? '#38f8ff' : '#4a6470');
  }

  private showToast(text: string): void {
    this.tweens.killTweensOf(this.toast);
    this.toast.setText(text).setAlpha(0);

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
    if (this.scene.isPaused(SCENES.GAME)) return;
    this.scene.pause(SCENES.GAME);
    this.scene.launch(SCENES.PAUSE, { levelId: this.levelId });
  }
}
