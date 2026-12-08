import Phaser from 'phaser';
import { GAME, SCENES } from '@/config/game';
import { synth } from '@/core/audio';
import { loadCrtEnabled, saveCrtEnabled } from '@/core/fx';
import { bus } from '@/core/EventBus';
import { input } from '@/systems/InputManager';

const VIGNETTE = 'fx-vignette';
const SCANLINES = 'fx-scanlines';

/**
 * A screen-space overlay that sits above every other scene: a soft vignette
 * plus an optional CRT scanline layer (toggle with C, remembered between
 * visits). It also owns the global mute key (M), since it is the one scene
 * that is always running.
 *
 * It is a scene of its own so Title, Level Select, Game, HUD and Pause all get
 * the same look without each one knowing about it. It has no interactive
 * objects, so clicks and taps pass straight through to the scenes below.
 */
export class FxScene extends Phaser.Scene {
  private scanlines?: Phaser.GameObjects.TileSprite;
  private crt = true;
  private status?: Phaser.GameObjects.Text;

  constructor() {
    super(SCENES.FX);
  }

  create(): void {
    this.makeTextures();

    this.add.image(0, 0, VIGNETTE).setOrigin(0).setScrollFactor(0);

    this.crt = loadCrtEnabled();
    this.scanlines = this.add
      .tileSprite(0, 0, GAME.WIDTH, GAME.HEIGHT, SCANLINES)
      .setOrigin(0)
      .setScrollFactor(0)
      .setAlpha(0.22)
      .setVisible(this.crt);

    // A faint flicker sells the CRT without being distracting.
    this.tweens.add({
      targets: this.scanlines,
      alpha: 0.16,
      duration: 90,
      yoyo: true,
      repeat: -1,
      repeatDelay: 2600,
    });

    // Letters are text while typing into a terminal, not toggles.
    this.input.keyboard?.on('keydown-C', () => {
      if (!input.isTyping) this.toggleCrt();
    });
    this.input.keyboard?.on('keydown-M', () => {
      if (input.isTyping) return;
      const muted = synth.toggleMute();
      this.flashStatus(muted ? 'SOUND OFF  [M]' : 'SOUND ON  [M]');
    });
    // The Pause menu toggles CRT through the bus.
    bus.on('settings:changed', ({ key }) => {
      if (key === 'crt' && this.crt !== loadCrtEnabled()) this.toggleCrt();
    });

    this.status = this.add
      .text(GAME.WIDTH - 14, GAME.HEIGHT - 12, '', {
        fontFamily: GAME.MONO,
        fontSize: '12px',
        color: '#7ef2ff',
        backgroundColor: '#0b1220cc',
        padding: { x: 6, y: 3 },
      })
      .setOrigin(1, 1)
      .setAlpha(0);
  }

  /** A small corner notice for the global toggles (C, M). */
  private flashStatus(text: string): void {
    if (!this.status) return;
    this.tweens.killTweensOf(this.status);
    this.status.setText(text).setAlpha(1);
    this.tweens.add({ targets: this.status, alpha: 0, delay: 1100, duration: 400 });
  }

  override update(_time: number, delta: number): void {
    // Stay above every other scene, even ones launched or raised after us
    // (GameScene raises the HUD each time a level starts).
    const manager = this.scene.manager;
    if (manager.getIndex(this) < manager.scenes.length - 1) this.scene.bringToTop();

    if (this.scanlines?.visible) this.scanlines.tilePositionY -= delta * 0.01;
  }

  private toggleCrt(): void {
    this.crt = !this.crt;
    this.scanlines?.setVisible(this.crt);
    saveCrtEnabled(this.crt);
    this.flashStatus(this.crt ? 'CRT ON  [C]' : 'CRT OFF  [C]');
  }

  private makeTextures(): void {
    if (!this.textures.exists(VIGNETTE)) {
      const tex = this.textures.createCanvas(VIGNETTE, GAME.WIDTH, GAME.HEIGHT);
      if (tex) {
        const ctx = tex.getContext();
        const cx = GAME.WIDTH / 2;
        const cy = GAME.HEIGHT / 2;
        const gradient = ctx.createRadialGradient(cx, cy, GAME.HEIGHT * 0.35, cx, cy, GAME.WIDTH * 0.62);
        gradient.addColorStop(0, 'rgba(0, 0, 0, 0)');
        gradient.addColorStop(1, 'rgba(0, 0, 0, 0.55)');
        ctx.fillStyle = gradient;
        ctx.fillRect(0, 0, GAME.WIDTH, GAME.HEIGHT);
        tex.refresh();
      }
    }

    if (!this.textures.exists(SCANLINES)) {
      const tex = this.textures.createCanvas(SCANLINES, 4, 4);
      if (tex) {
        const ctx = tex.getContext();
        ctx.clearRect(0, 0, 4, 4);
        ctx.fillStyle = 'rgba(0, 0, 0, 0.9)';
        ctx.fillRect(0, 2, 4, 1);
        ctx.fillStyle = 'rgba(120, 255, 255, 0.12)';
        ctx.fillRect(0, 0, 4, 1);
        tex.refresh();
      }
    }
  }
}
