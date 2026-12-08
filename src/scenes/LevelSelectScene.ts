import Phaser from 'phaser';
import { formatTime } from '@/ai/echo';
import { dailySeed } from '@/ai/rng';
import { GAME, SCENES } from '@/config/game';
import { resolveTheme } from '@/config/theme';
import { createBackground } from '@/core/background';
import { glitchIn, glitchOut } from '@/core/fx';
import { SECRET_LEVEL, WORLDS } from '@/levels/worlds';
import { save } from '@/systems/SaveManager';
import { gameState } from '@/systems/GameState';
import type { LevelDef } from '@/types';

interface Entry {
  kind: 'level' | 'sector' | 'secret';
  level?: LevelDef;
  label: string;
  locked: boolean;
  row: Phaser.GameObjects.Text;
}

const LEFT = 56;
const TOP = 118;
const ROW_H = 30;

function fileName(level: LevelDef, index: number): string {
  const slug = level.name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_|_$/g, '');
  return `${String(index + 1).padStart(2, '0')}_${slug}.sys`;
}

/**
 * Level select as a file tree: every layer is a file, locked ones say so,
 * best times and ranks sit next to them. The Corrupted Sector (generated) and
 * the secret branch live at the bottom. U unlocks everything (judges).
 */
export class LevelSelectScene extends Phaser.Scene {
  private entries: Entry[] = [];
  private selected = 0;
  private detail!: Phaser.GameObjects.Text;
  private notice!: Phaser.GameObjects.Text;

  constructor() {
    super(SCENES.LEVEL_SELECT);
  }

  create(): void {
    this.entries = [];
    createBackground(this, resolveTheme('boot'), GAME.WIDTH);
    this.add.rectangle(24, 24, GAME.WIDTH - 48, GAME.HEIGHT - 48, 0x050d16, 0.9).setOrigin(0).setStrokeStyle(1, 0x38f8ff, 0.5);
    this.add.rectangle(24, 24, GAME.WIDTH - 48, 26, 0x0e2a3c, 1).setOrigin(0);
    this.mono(38, 37, 'patch@decodify: ~/kernel — level select', 13, '#9ff6ff').setOrigin(0, 0.5);
    this.mono(GAME.WIDTH - 38, 37, 'The Corrupted Kernel', 13, '#ffd166').setOrigin(1, 0.5);
    this.mono(LEFT - 8, 74, '$ tree --best /kernel', 14, '#7ef2d0');
    this.mono(LEFT - 8, 96, '/kernel', 14, '#dbe7ff');

    const levels = WORLDS.flatMap((world) => world.levels);
    levels.forEach((level, i) => {
      const locked = !save.isUnlocked(level.id);
      this.addEntry('level', fileName(level, i), locked, level);
    });
    this.addEntry('sector', 'corrupted_sector/', false);
    const secretUnlocked = save.isUnlocked(SECRET_LEVEL.id);
    this.addEntry('secret', secretUnlocked ? '.dev_null (secret branch)' : '.??????', !secretUnlocked, SECRET_LEVEL);

    this.detail = this.mono(GAME.WIDTH / 2 + 110, TOP, '', 13, '#dbe7ff')
      .setWordWrapWidth(GAME.WIDTH / 2 - 170)
      .setLineSpacing(5);
    this.notice = this.mono(LEFT - 8, TOP + this.entries.length * ROW_H + 14, '', 12, '#ffd166');

    this.mono(
      GAME.WIDTH / 2,
      GAME.HEIGHT - 44,
      '↑ ↓ select    ENTER play    1-9 quick play    U unlock all    ESC back',
      13,
      '#dbe7ff',
    ).setOrigin(0.5);

    this.select(0);

    const keys = this.input.keyboard;
    keys?.on('keydown-UP', () => this.select(this.selected - 1));
    keys?.on('keydown-DOWN', () => this.select(this.selected + 1));
    keys?.on('keydown-LEFT', () => this.select(this.selected - 1));
    keys?.on('keydown-RIGHT', () => this.select(this.selected + 1));
    keys?.on('keydown-W', () => this.select(this.selected - 1));
    keys?.on('keydown-S', () => this.select(this.selected + 1));
    keys?.on('keydown-ENTER', () => this.startSelected());
    keys?.on('keydown-SPACE', () => this.startSelected());
    keys?.on('keydown-U', () => {
      save.unlockAll([...levels.map((l) => l.id), SECRET_LEVEL.id]);
      this.scene.restart();
    });
    keys?.on('keydown-ESC', () => glitchOut(this, () => this.scene.start(SCENES.TITLE)));
    keys?.on('keydown', (event: KeyboardEvent) => {
      const match = /^Digit([1-9])$/.exec(event.code);
      if (!match) return;
      const index = Number(match[1]) - 1;
      if (index < this.entries.length) {
        this.select(index);
        this.startSelected();
      }
    });
    glitchIn(this);
  }

  private mono(x: number, y: number, text: string, size: number, color: string): Phaser.GameObjects.Text {
    return this.add.text(x, y, text, { fontFamily: GAME.MONO, fontSize: `${size}px`, color });
  }

  private addEntry(kind: Entry['kind'], label: string, locked: boolean, level?: LevelDef): void {
    const index = this.entries.length;
    const row = this.mono(LEFT, TOP + index * ROW_H, '', 15, '#dbe7ff')
      .setPadding(6, 4, 6, 4)
      .setFixedSize(GAME.WIDTH / 2 + 30, ROW_H - 4)
      .setInteractive({ useHandCursor: true });
    row.on('pointerover', () => this.select(index));
    row.on('pointerdown', () => {
      this.select(index);
      this.startSelected();
    });
    this.entries.push({ kind, level, label, locked, row });
  }

  private rowText(entry: Entry, index: number): string {
    const last = index === this.entries.length - 1;
    const branch = last ? '└──' : '├──';
    const best = entry.level ? save.bestFor(entry.level.id) : undefined;
    let status: string;
    if (entry.kind === 'sector') status = '[ GEN ]';
    else if (entry.locked) status = '[LOCK ]';
    else if (best) status = '[ OK  ]';
    else status = '[ NEW ]';
    const time = best?.timeMs !== undefined ? formatTime(best.timeMs) : '';
    const rank = best?.rank ?? '';
    return `${branch} ${entry.label.padEnd(26)} ${status} ${time.padStart(8)} ${rank}`;
  }

  private select(index: number): void {
    if (this.entries.length === 0) return;
    this.selected = (index + this.entries.length) % this.entries.length;
    this.entries.forEach((entry, i) => {
      const active = i === this.selected;
      const colour =
        entry.kind === 'secret' ? '#ffd700' : entry.kind === 'sector' ? '#ff7ac6' : entry.locked ? '#5d6f85' : '#dbe7ff';
      entry.row
        .setText(`${active ? '>' : ' '}${this.rowText(entry, i)}`)
        .setColor(colour)
        .setBackgroundColor(active ? '#12435c' : '#00000000');
    });
    this.detail?.setText(this.describe(this.entries[this.selected]));
  }

  private describe(entry: Entry): string {
    if (entry.kind === 'sector') {
      return [
        'CORRUPTED SECTOR  (bonus)',
        '',
        'A level that did not exist a second ago.',
        'ECHO asks the model to design one; every',
        'reply is validated and jump-checked.',
        'Offline? A seeded generator builds one',
        `instead. Today's seed: ${dailySeed()}.`,
      ].join('\n');
    }
    const level = entry.level!;
    if (entry.locked) {
      return entry.kind === 'secret'
        ? ['??????', '', 'Some branches are never meant to ship.', 'Collect three gold words:', '  git · checkout · secret'].join('\n')
        : [level.name.toUpperCase(), '', 'LOCKED: repair the previous layer.', '', '(judges: press U to unlock all)'].join('\n');
    }
    const best = save.bestFor(level.id);
    return [
      `${level.name.toUpperCase()}   ${level.id}`,
      '',
      level.hint ?? '',
      '',
      `par         ${level.par ?? 60}s`,
      `best time   ${best?.timeMs !== undefined ? formatTime(best.timeMs) : '--:--.-'}`,
      `best rank   ${best?.rank ?? '-'}`,
      `best        ${best ? `${best.coins} tokens · ${best.score} pts` : 'not played yet'}`,
    ].join('\n');
  }

  private startSelected(): void {
    const entry = this.entries[this.selected];
    if (!entry) return;
    if (entry.locked) {
      this.cameras.main.shake(120, 0.004);
      this.notice.setText('locked. finish the previous layer (or press U).');
      return;
    }
    if (entry.kind === 'sector') {
      glitchOut(this, () => this.scene.start(SCENES.SECTOR));
      return;
    }
    const level = entry.level!;
    glitchOut(this, () => {
      gameState.startRun(level.id);
      this.scene.start(SCENES.GAME, { levelId: level.id });
    });
  }
}
