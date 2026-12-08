import Phaser from 'phaser';
import { aiAvailable } from '@/ai/client';
import { dailySeed } from '@/ai/rng';
import { createSector, generateSector, type SectorResult } from '@/ai/sector';
import { GAME, SCENES } from '@/config/game';
import { resolveTheme } from '@/config/theme';
import { createBackground } from '@/core/background';
import { glitchIn, glitchOut } from '@/core/fx';
import { registerLevel } from '@/levels/worlds';
import { gameState } from '@/systems/GameState';

/** Give the model this long in total before the seeded generator takes over. */
const AI_DEADLINE_MS = 16_000;

/**
 * Corrupted Sector: generate a level, show where it came from, play it.
 * ENTER skips the wait (seeded generator), R rolls a new seed, D goes back to
 * today's seed, ESC returns to level select. Never waits forever.
 */
export class SectorScene extends Phaser.Scene {
  private seed = dailySeed();
  private log!: Phaser.GameObjects.Text;
  private lines: string[] = [];
  private result?: SectorResult;
  private ticket = 0;
  private spinner?: Phaser.Time.TimerEvent;

  constructor() {
    super(SCENES.SECTOR);
  }

  create(data: { seed?: number } = {}): void {
    this.seed = data.seed ?? dailySeed();
    this.result = undefined;
    createBackground(this, resolveTheme('kernel'), GAME.WIDTH);
    this.add.rectangle(40, 40, GAME.WIDTH - 80, GAME.HEIGHT - 80, 0x050d16, 0.94).setOrigin(0).setStrokeStyle(1, 0xff7ac6, 0.6);
    this.add
      .text(GAME.WIDTH / 2, 70, 'CORRUPTED SECTOR', {
        fontFamily: GAME.FONT,
        fontSize: '30px',
        fontStyle: 'bold',
        color: '#ff7ac6',
      })
      .setOrigin(0.5);
    this.log = this.add.text(70, 110, '', {
      fontFamily: GAME.MONO,
      fontSize: '14px',
      color: '#dbe7ff',
      lineSpacing: 6,
      wordWrap: { width: GAME.WIDTH - 140 },
    });
    this.add
      .text(GAME.WIDTH / 2, GAME.HEIGHT - 62, 'ENTER play / skip wait    R new seed    D daily seed    ESC back', {
        fontFamily: GAME.MONO,
        fontSize: '13px',
        color: '#c9d6e8',
      })
      .setOrigin(0.5);

    const keys = this.input.keyboard;
    keys?.on('keydown-ENTER', () => this.enter());
    keys?.on('keydown-SPACE', () => this.enter());
    keys?.on('keydown-R', () => this.scene.restart({ seed: Math.floor(Math.random() * 90_000_000) + 10_000_000 }));
    keys?.on('keydown-D', () => this.scene.restart({ seed: dailySeed() }));
    keys?.on('keydown-ESC', () => glitchOut(this, () => this.scene.start(SCENES.LEVEL_SELECT)));
    this.events.once('shutdown', () => {
      this.ticket += 1;
    });

    this.generate();
    glitchIn(this);
  }

  private print(line: string): void {
    this.lines.push(line);
    this.log.setText(this.lines.slice(-14).join('\n'));
  }

  private generate(): void {
    this.lines = [];
    const ticket = ++this.ticket;
    this.print(`$ ./generate_sector --seed ${this.seed}`);
    if (!aiAvailable()) {
      this.print('> model offline: using the seeded generator (same seed = same level)');
      this.finish(ticket, { level: generateSector(this.seed), source: 'procedural', notes: [] });
      return;
    }
    this.print('> asking the model to design a level from the schema…');
    this.print('> every reply is checked: validateLevel, jump envelope, token budget');
    let dots = 0;
    this.spinner = this.time.addEvent({
      delay: 400,
      loop: true,
      callback: () => {
        dots = (dots + 1) % 4;
        this.lines[this.lines.length - 1] = `> waiting for the model${'.'.repeat(dots)}   (ENTER = skip)`;
        this.log.setText(this.lines.slice(-14).join('\n'));
      },
    });
    this.print('> waiting for the model');

    const deadline = this.time.delayedCall(AI_DEADLINE_MS, () => {
      if (ticket !== this.ticket || this.result) return;
      this.print('> model too slow: seeded generator takes over');
      this.finish(ticket, { level: generateSector(this.seed), source: 'procedural', notes: ['timeout'] });
    });
    void createSector(this.seed).then((result) => {
      deadline.remove();
      this.finish(ticket, result);
    });
  }

  private finish(ticket: number, result: SectorResult): void {
    // Ticket bumps on shutdown, so a late reply after leaving is ignored.
    // (Not sys.isActive(): that is false during create(), where the offline path finishes.)
    if (ticket !== this.ticket || this.result) return;
    this.spinner?.remove();
    this.result = result;
    const level = result.level;
    registerLevel(level);
    const objects = level.objects ?? [];
    const count = (type: string) => objects.filter((o) => o.type === type).length;
    if (result.notes.length > 0) this.print(`> model level rejected: ${result.notes.slice(0, 2).join('; ')}`);
    this.print('');
    this.print(
      result.source === 'ai'
        ? `> source: MODEL (validated)  "${level.name}"`
        : `> source: seeded generator   seed ${level.seed}`,
    );
    const n = (k: number, word: string) => `${k} ${word}${k === 1 ? '' : 's'}`;
    this.print(
      `> ${level.map[0].length}x${level.map.length} tiles · ${n(count('terminal'), 'terminal')} · ${n(count('enemy.walker') + count('enemy.forkbomb'), 'enemy').replace('enemys', 'enemies')} · ${n(count('hazard.firewall'), 'firewall')} · ${n(count('coin'), 'token')}`,
    );
    this.print(`> par ${level.par}s · completable with margin (jump envelope check)`);
    this.print('');
    this.print('> ENTER to play');
  }

  private enter(): void {
    if (!this.result) {
      // Skip the wait: the seeded level is instant and always valid.
      this.ticket += 1;
      const ticket = this.ticket;
      this.print('> skipped: seeded generator');
      this.finish(ticket, { level: generateSector(this.seed), source: 'procedural', notes: [] });
      return;
    }
    const level = this.result.level;
    glitchOut(this, () => {
      gameState.startRun(level.id);
      this.scene.start(SCENES.GAME, { levelId: level.id });
    });
  }
}
