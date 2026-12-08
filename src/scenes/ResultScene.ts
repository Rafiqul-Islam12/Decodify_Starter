import Phaser from 'phaser';
import { formatTime } from '@/ai/echo';
import { aiSummary, templateSummary, type RunFacts } from '@/ai/summary';
import { DEPTH, GAME, SCENES } from '@/config/game';
import { bus } from '@/core/EventBus';
import { glitchIn, glitchOut } from '@/core/fx';
import { getLevel, nextLevel } from '@/levels/worlds';
import { EXPLOITS, exploitCount } from '@/systems/exploits';
import { gameState } from '@/systems/GameState';
import { rankFor } from '@/systems/rank';
import { save } from '@/systems/SaveManager';
import { Button } from '@/ui/Button';
import type { RunResult } from '@/types';

const RANK_COLOURS: Record<string, string> = { S: '#ffd700', A: '#7ef2d0', B: '#9fb4cc' };

/** End-of-level / game-over screen: rank, stats, best time and a commit-style summary. */
export class ResultScene extends Phaser.Scene {
  private result!: RunResult;
  private summaryText?: Phaser.GameObjects.Text;
  private summaryTarget = '';
  private summaryShown = 0;

  constructor() {
    super(SCENES.RESULT);
  }

  create(data: RunResult): void {
    this.result = data;
    const complete = data.outcome === 'complete';
    const level = getLevel(data.levelId);
    const next = nextLevel(data.levelId);
    const best = save.bestFor(data.levelId);
    const timeMs = data.timeMs ?? 0;
    const deaths = data.deaths ?? 0;
    const assisted = !!data.assisted;
    const rank = complete && !assisted ? rankFor(timeMs, deaths, level?.par) : null;
    const isFinale = complete && data.levelId === '1-5';
    const isSector = data.levelId.startsWith('sector');
    const cx = GAME.WIDTH / 2;

    this.add
      .rectangle(0, 0, GAME.WIDTH, GAME.HEIGHT, complete ? 0x0c1f18 : 0x26141a, 0.95)
      .setOrigin(0)
      .setDepth(DEPTH.background);

    this.add
      .text(cx, 70, complete ? (level?.finale ?? 'LAYER REPAIRED') : 'GAME OVER', {
        fontFamily: GAME.FONT,
        fontSize: '48px',
        fontStyle: 'bold',
        color: complete ? '#b7f0c8' : '#ffb4b4',
        stroke: '#0b1220',
        strokeThickness: 8,
      })
      .setOrigin(0.5)
      .setDepth(DEPTH.overlay);

    this.add
      .text(cx, 116, level?.name ?? data.levelId, { fontFamily: GAME.FONT, fontSize: '19px', color: '#eaf3ff' })
      .setOrigin(0.5)
      .setDepth(DEPTH.overlay);

    // Rank badge.
    const badgeX = cx + 250;
    this.add.rectangle(badgeX, 214, 116, 116, 0x0b1220, 0.9).setStrokeStyle(2, 0x38f8ff, 0.6).setDepth(DEPTH.overlay);
    this.add
      .text(badgeX, 204, rank ?? (assisted && complete ? 'AST' : '—'), {
        fontFamily: GAME.FONT,
        fontSize: rank ? '72px' : '34px',
        fontStyle: 'bold',
        color: rank ? RANK_COLOURS[rank] : '#7d95ab',
      })
      .setOrigin(0.5)
      .setDepth(DEPTH.overlay);
    this.add
      .text(badgeX, 262, rank ? `rank · par ${level?.par ?? 60}s` : assisted ? 'assist mode' : 'no rank', {
        fontFamily: GAME.MONO,
        fontSize: '11px',
        color: '#7d95ab',
      })
      .setOrigin(0.5)
      .setDepth(DEPTH.overlay);

    const newBest = complete && !assisted && best?.timeMs === timeMs;
    const lines = [
      `Time            ${formatTime(timeMs)}${newBest ? '   NEW BEST' : ''}`,
      `Best time       ${best?.timeMs !== undefined ? formatTime(best.timeMs) : '--:--.-'}`,
      `Deaths          ${deaths}`,
      `Rewinds used    ${data.rewinds ?? 0}`,
      `Tokens spent    ${data.tokensSpent ?? 0}   (wallet ${data.coins})`,
      `Exploits        ${exploitCount((f) => save.hasFragment(f))}/${EXPLOITS.length}`,
      `Score           ${data.score}`,
    ];
    this.add
      .text(cx - 330, 150, lines.join('\n'), {
        fontFamily: GAME.MONO,
        fontSize: '16px',
        color: '#dbe7ff',
        lineSpacing: 7,
      })
      .setDepth(DEPTH.overlay);

    // git-style one-line summary: template now, the model's line if it arrives.
    const facts: RunFacts = {
      outcome: data.outcome,
      levelName: level?.name ?? data.levelId,
      theme: level?.theme,
      timeText: formatTime(timeMs),
      deaths,
      rewinds: data.rewinds ?? 0,
      tokensSpent: data.tokensSpent ?? 0,
      terminals: data.terminals ?? 0,
    };
    this.add
      .text(cx - 330, 350, '$ git log -1 --oneline', { fontFamily: GAME.MONO, fontSize: '12px', color: '#5a7a8c' })
      .setDepth(DEPTH.overlay);
    const hash = Math.floor(Math.random() * 0xfffffff).toString(16).padStart(7, '0');
    this.add
      .text(cx - 330, 370, hash, { fontFamily: GAME.MONO, fontSize: '14px', color: '#ffd166' })
      .setDepth(DEPTH.overlay);
    this.summaryText = this.add
      .text(cx - 330 + 72, 370, '', {
        fontFamily: GAME.MONO,
        fontSize: '14px',
        color: '#e8fbff',
        wordWrap: { width: 600 },
      })
      .setDepth(DEPTH.overlay);
    this.setSummary(templateSummary(facts));
    void aiSummary(facts).then((line) => {
      if (line && this.sys.isActive() && this.result === data) this.setSummary(line);
    });

    // Buttons.
    const primaryLabel = isFinale
      ? 'Continue'
      : complete && next
        ? `Next: ${next.name}`
        : isSector && complete
          ? 'New sector'
          : complete
            ? 'Back to level select'
            : 'Try again';
    const primary = () => {
      if (isFinale) this.go(() => this.scene.start(SCENES.ENDING));
      else if (complete && next) this.startNext(next.id);
      else if (isSector && complete) this.go(() => this.scene.start(SCENES.SECTOR));
      else if (complete) this.toSelect();
      else this.retry();
    };
    new Button(this, cx - 140, 440, primaryLabel, { primary: true, width: 260, onClick: primary }).setDepth(DEPTH.overlay);
    new Button(this, cx + 140, 440, complete ? 'Retry this level' : 'Level select', {
      width: 260,
      onClick: () => (complete ? this.retry() : this.toSelect()),
    }).setDepth(DEPTH.overlay);

    this.add
      .text(cx, GAME.HEIGHT - 26, 'ENTER  continue      R  retry      ESC  level select', {
        fontFamily: GAME.MONO,
        fontSize: '12px',
        color: '#c9d6e8',
      })
      .setOrigin(0.5)
      .setDepth(DEPTH.overlay);

    this.input.keyboard?.on('keydown-ENTER', primary);
    this.input.keyboard?.on('keydown-ESC', () => this.toSelect());
    this.input.keyboard?.on('keydown-R', () => this.retry());
    glitchIn(this);
  }

  override update(_time: number, delta: number): void {
    if (!this.summaryText || this.summaryShown >= this.summaryTarget.length) return;
    this.summaryShown = Math.min(this.summaryTarget.length, this.summaryShown + delta / 18);
    this.summaryText.setText(this.summaryTarget.slice(0, Math.floor(this.summaryShown)));
  }

  private setSummary(line: string): void {
    this.summaryTarget = line;
    this.summaryShown = 0;
  }

  private go(next: () => void): void {
    glitchOut(this, next);
  }

  private startNext(levelId: string): void {
    this.go(() => {
      gameState.startLevel(levelId);
      this.scene.start(SCENES.GAME, { levelId });
    });
  }

  private retry(): void {
    this.go(() => {
      gameState.startRun(this.result.levelId);
      this.scene.start(SCENES.GAME, { levelId: this.result.levelId });
    });
  }

  private toSelect(): void {
    this.go(() => {
      bus.emit('toast', { text: '' });
      gameState.reset();
      this.scene.start(SCENES.LEVEL_SELECT);
    });
  }
}
