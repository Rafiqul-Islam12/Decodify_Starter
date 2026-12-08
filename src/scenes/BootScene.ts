import Phaser from 'phaser';
import { GAME, SCENES } from '@/config/game';
import { loadTuningOverrides } from '@/config/physics';
import { resolveTheme } from '@/config/theme';
import { registerAnimations } from '@/core/animations';
import { createBackground } from '@/core/background';
import { createGameTextures } from '@/core/textures';
import { PLAYER_SPEC } from '@/content/player';
import { save } from '@/systems/SaveManager';
import { bus } from '@/core/EventBus';
import { glitchIn } from '@/core/fx';

/**
 * Boot: build the generated art and restore tuning, then move on.
 * Nothing is drawn here — this scene exists so the rest of the game can assume
 * textures already exist. Animations are registered at the end of preload, so
 * custom spritesheets have loaded by then.
 */
export class BootScene extends Phaser.Scene {
  constructor() {
    super(SCENES.BOOT);
  }

  create(): void {
    loadTuningOverrides();
    createGameTextures(this);
    this.scene.start(SCENES.PRELOAD);
  }
}

/**
 * Preload: the place to load external files.
 *
 * The starter has none, so this scene is instant. It is still here because
 * every workshop participant eventually adds a sprite, and this is where it
 * goes. See docs/CHARACTERS.md for the full draw → export → load walkthrough.
 */
export class PreloadScene extends Phaser.Scene {
  constructor() {
    super(SCENES.PRELOAD);
  }

  preload(): void {
    // Ready-made examples live in public/assets/demo-*.png. Uncomment to try
    // them before drawing your own (see docs/CHARACTERS.md).
    // this.load.spritesheet('demo-hero', 'assets/demo-hero.png', {
    //   frameWidth: 32,
    //   frameHeight: 32,
    // });
    // this.load.image('demo-npc', 'assets/demo-npc.png');
    // this.load.spritesheet('demo-enemy', 'assets/demo-enemy.png', {
    //   frameWidth: 32,
    //   frameHeight: 32,
    // });
    //
    // Your hero: an 8-frame strip, 32×32 per frame (256×32 total).
    // this.load.spritesheet('my-hero', 'assets/hero.png', {
    //   frameWidth: 32,
    //   frameHeight: 32,
    // });
    //
    // NPC or single sprite: a 32×32 PNG with a transparent background.
    // this.load.image('npc-smith', 'assets/npc-smith.png');
    //
    // Then point `PLAYER_SPEC.texture` (src/content/player.ts) or the level
    // object's `"texture"` at the new key.
  }

  create(): void {
    // Animations are registered *after* preload, so a custom hero sheet is
    // guaranteed to exist when the animation frames are resolved.
    registerAnimations(this, PLAYER_SPEC);
    // The overlay runs for the whole session, above every other scene.
    this.scene.launch(SCENES.FX);
    this.scene.start(SCENES.TITLE);
  }
}

const TAGLINE = 'Hack the game. Repair the kernel.';
const FOOTER = `${TAGLINE}   ·   R resets saved progress`;
const BOOT_TEXT = [
  'BIOS v0.9 ......... ok',
  'mount /dev/kernel . CORRUPTED (12%)',
  'load echo.proc .... ok, sarcastic',
  'spawn patch.exe ... ready',
];

export class TitleScene extends Phaser.Scene {
  private resetArmed = false;
  private footer!: Phaser.GameObjects.Text;

  constructor() {
    super(SCENES.TITLE);
  }

  create(): void {
    const theme = resolveTheme('boot');
    createBackground(this, theme, GAME.WIDTH);

    const centerX = GAME.WIDTH / 2;

    // Boot log, typed out in the corner (skippable: ENTER works at once).
    const boot = this.add.text(24, 22, '', {
      fontFamily: GAME.MONO,
      fontSize: '12px',
      color: '#5bff9c',
      lineSpacing: 3,
    });
    const full = BOOT_TEXT.join('\n');
    let typed = 0;
    this.time.addEvent({
      delay: 14,
      repeat: full.length - 1,
      callback: () => {
        typed += 1;
        boot.setText(full.slice(0, typed) + (typed < full.length ? '▌' : ''));
      },
    });

    // The logo: the name stays "DECODIFY"; two colour ghosts and the odd
    // torn slice make it look subtly corrupted.
    const logoStyle = {
      fontFamily: GAME.FONT,
      fontSize: '72px',
      fontStyle: 'bold',
      color: '#ffffff',
      stroke: '#1b2430',
      strokeThickness: 10,
    };
    const ghostA = this.add.text(centerX, 150, 'DECODIFY', { ...logoStyle, color: '#38f8ff', stroke: '#38f8ff' })
      .setOrigin(0.5).setAlpha(0).setBlendMode(Phaser.BlendModes.ADD);
    const ghostB = this.add.text(centerX, 150, 'DECODIFY', { ...logoStyle, color: '#ff3d9e', stroke: '#ff3d9e' })
      .setOrigin(0.5).setAlpha(0).setBlendMode(Phaser.BlendModes.ADD);
    const logo = this.add.text(centerX, 150, 'DECODIFY', logoStyle).setOrigin(0.5).setShadow(0, 6, '#00000055', 12);
    this.time.addEvent({
      delay: 90,
      loop: true,
      callback: () => {
        const burst = Math.random() < 0.08;
        const jitter = burst ? 6 : 1.5;
        ghostA.setPosition(centerX - jitter, 150 + (burst ? -2 : 0)).setAlpha(burst ? 0.55 : 0.18);
        ghostB.setPosition(centerX + jitter, 150 + (burst ? 2 : 0)).setAlpha(burst ? 0.55 : 0.18);
        logo.setX(centerX + (burst ? Phaser.Math.Between(-3, 3) : 0));
        if (burst) bus.emit('sfx', { name: 'denied' });
      },
    });

    this.add
      .text(centerX, 214, 'The Corrupted Kernel', {
        fontFamily: GAME.FONT,
        fontSize: '20px',
        color: '#eaf3ff',
      })
      .setOrigin(0.5);

    const hero = this.add.sprite(centerX, 300, PLAYER_SPEC.texture, 0).setScale(3);
    hero.play('player-run');
    this.tweens.add({
      targets: hero,
      y: 284,
      duration: 420,
      yoyo: true,
      repeat: -1,
      ease: 'Sine.easeInOut',
    });

    const prompt = this.add
      .text(centerX, 392, 'Press ENTER or tap to play', {
        fontFamily: GAME.FONT,
        fontSize: '24px',
        color: '#ffd166',
      })
      .setOrigin(0.5)
      .setShadow(0, 3, '#00000066', 6);
    this.tweens.add({ targets: prompt, alpha: 0.55, duration: 700, yoyo: true, repeat: -1 });

    this.add
      .text(
        centerX,
        446,
        [
          'A / D or ← →  move     SPACE  jump     SHIFT  glitch dash     X  rewind     E  hack terminal',
          'H  ask ECHO for a hint     ESC  pause     ~  tuning     M  mute     C  CRT scanlines',
        ].join('\n'),
        {
          fontFamily: GAME.MONO,
          fontSize: '13px',
          color: '#dbe7ff',
          align: 'center',
          lineSpacing: 6,
        },
      )
      .setOrigin(0.5);

    this.footer = this.add
      .text(centerX, GAME.HEIGHT - 28, FOOTER, {
        fontFamily: GAME.MONO,
        fontSize: '12px',
        color: '#c9d6e8',
      })
      .setOrigin(0.5);

    this.input.keyboard?.on('keydown-ENTER', () => this.play());
    this.input.keyboard?.on('keydown-SPACE', () => this.play());
    this.input.once('pointerdown', () => this.play());
    this.input.keyboard?.on('keydown-R', () => this.resetProgress());
    glitchIn(this);
  }

  private play(): void {
    this.scene.start(SCENES.LEVEL_SELECT);
  }

  private resetProgress(): void {
    if (!this.resetArmed) {
      this.resetArmed = true;
      this.footer.setText('Press R again to erase saved progress').setColor('#ffb4b4');
      this.time.delayedCall(2500, () => {
        this.resetArmed = false;
        this.footer.setText(FOOTER).setColor('#c9d6e8');
      });
      return;
    }

    save.reset();
    this.resetArmed = false;
    this.footer.setText('Progress erased.').setColor('#b7f0c8');
  }
}
