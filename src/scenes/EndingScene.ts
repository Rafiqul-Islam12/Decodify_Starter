import Phaser from 'phaser';
import { formatTime } from '@/ai/echo';
import { aiSummary, templateSummary } from '@/ai/summary';
import { GAME, SCENES } from '@/config/game';
import { resolveTheme } from '@/config/theme';
import { createBackground } from '@/core/background';
import { bus } from '@/core/EventBus';
import { glitchIn, glitchOut } from '@/core/fx';
import { EXPLOITS, exploitCount } from '@/systems/exploits';
import { gameState } from '@/systems/GameState';
import { save } from '@/systems/SaveManager';

const BOOT_LINES = [
  '> fsck /kernel ...................... clean',
  '> heap ............................. 0 leaks',
  '> firewall.rules ............. sane, mostly',
  '> recycle bin ........ emptied, ghosts freed',
  '> corruptor.exe ................ terminated',
  '> ECHO ................. still sarcastic. ok',
];

const CREDITS = [
  'DECODIFY: THE CORRUPTED KERNEL',
  '',
  'a hackathon game about hacking the game',
  '',
  'Design, code, levels ........ the Decodify team',
  'Engine ............. Phaser 3 + TypeScript + Vite',
  'Art ......... generated in code (src/core/textures.ts)',
  'Music & SFX ...... WebAudio synth (src/core/audio.ts)',
  'ECHO, Director, Sector ... any OpenAI-compatible model',
  '                          with offline fallbacks',
  '',
  'No external assets were harmed in the making of this game.',
  '',
  'Thanks for playing, Patch.',
];

/** "SYSTEM RESTORED": boot log, run summary, then rolling credits. */
export class EndingScene extends Phaser.Scene {
  constructor() {
    super(SCENES.ENDING);
  }

  create(): void {
    createBackground(this, resolveTheme('boot'), GAME.WIDTH);
    this.add.rectangle(0, 0, GAME.WIDTH, GAME.HEIGHT, 0x02060b, 0.75).setOrigin(0);
    const cx = GAME.WIDTH / 2;

    const log = this.add.text(70, 40, '', { fontFamily: GAME.MONO, fontSize: '14px', color: '#7ef2d0', lineSpacing: 5 });
    let shown = 0;
    this.time.addEvent({
      delay: 260,
      repeat: BOOT_LINES.length - 1,
      callback: () => {
        shown += 1;
        log.setText(BOOT_LINES.slice(0, shown).join('\n'));
        bus.emit('sfx', { name: 'checkpoint' });
      },
    });

    const title = this.add
      .text(cx, 250, 'SYSTEM RESTORED', {
        fontFamily: GAME.FONT,
        fontSize: '58px',
        fontStyle: 'bold',
        color: '#b7f0c8',
        stroke: '#0b1220',
        strokeThickness: 8,
      })
      .setOrigin(0.5)
      .setAlpha(0);
    this.time.delayedCall(BOOT_LINES.length * 260 + 200, () => {
      bus.emit('sfx', { name: 'complete' });
      this.cameras.main.flash(300, 183, 240, 200);
      this.tweens.add({ targets: title, alpha: 1, duration: 300, ease: 'Stepped' });
      glitchIn(this);
    });

    const facts = {
      outcome: 'complete' as const,
      levelName: 'the kernel',
      theme: 'kernel' as const,
      timeText: formatTime(gameState.runMs),
      deaths: gameState.runDeaths,
      rewinds: gameState.stats.rewinds,
      tokensSpent: gameState.stats.tokensSpent,
      terminals: gameState.stats.terminals,
    };
    const summary = this.add
      .text(
        cx,
        318,
        [
          `run time ${formatTime(gameState.runMs)}   ·   deaths ${gameState.runDeaths}   ·   layers ${Math.max(1, gameState.cleared.length)}/5   ·   exploits ${exploitCount((f) => save.hasFragment(f))}/${EXPLOITS.length}`,
          '',
          templateSummary(facts),
        ].join('\n'),
        { fontFamily: GAME.MONO, fontSize: '14px', color: '#dbe7ff', align: 'center', lineSpacing: 4 },
      )
      .setOrigin(0.5, 0)
      .setAlpha(0);
    void aiSummary(facts).then((line) => {
      if (!line || !this.sys.isActive()) return;
      const lines = summary.text.split('\n');
      lines[2] = line;
      summary.setText(lines.join('\n'));
    });
    this.time.delayedCall(BOOT_LINES.length * 260 + 900, () => {
      this.tweens.add({ targets: summary, alpha: 1, duration: 500 });
    });

    // Rolling credits.
    const credits = this.add
      .text(cx, GAME.HEIGHT + 20, CREDITS.join('\n'), {
        fontFamily: GAME.MONO,
        fontSize: '14px',
        color: '#9fb4cc',
        align: 'center',
        lineSpacing: 6,
      })
      .setOrigin(0.5, 0);
    this.time.delayedCall(BOOT_LINES.length * 260 + 2600, () => {
      this.tweens.add({ targets: [log, title, summary], alpha: 0, duration: 600 });
      this.tweens.add({ targets: credits, y: 90, duration: 6000, ease: 'Sine.easeOut' });
    });

    this.add
      .text(cx, GAME.HEIGHT - 20, 'ENTER / ESC  level select', { fontFamily: GAME.MONO, fontSize: '12px', color: '#c9d6e8' })
      .setOrigin(0.5);
    const leave = () =>
      glitchOut(this, () => {
        gameState.reset();
        this.scene.start(SCENES.LEVEL_SELECT);
      });
    this.input.keyboard?.on('keydown-ENTER', leave);
    this.input.keyboard?.on('keydown-ESC', leave);
    this.input.once('pointerdown', leave);
  }
}
