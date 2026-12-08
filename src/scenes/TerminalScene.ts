import Phaser from 'phaser';
import { aiAvailable } from '@/ai/client';
import { examplePhrase, interpretCommand } from '@/ai/nlCommand';
import { DEPTH, GAME, SCENES } from '@/config/game';
import { bus } from '@/core/EventBus';
import { gameState } from '@/systems/GameState';
import { input } from '@/systems/InputManager';
import { renderCode } from '@/systems/terminalLogic';
import type { Terminal } from '@/entities/Terminal';
import type { GameScene } from '@/scenes/GameScene';

const PANEL_W = 680;
const ROW_H = 36;
const SHORT_MESSAGE = 'Not enough tokens. Press R to restart.';
const MAX_TYPED = 64;
const PATCH_CHAR_MS = 16;

type Mode = 'menu' | 'typing' | 'busy';

/**
 * The Patch Terminal window. The game is paused underneath; picking a value
 * "compiles" it and drops straight back into the changed world.
 *
 * Two ways to patch:
 *  - menu: ↑/↓ and ENTER, as before;
 *  - plain English: press T, type "make the bridge solid", ENTER. The text is
 *    mapped to ONE of this terminal's options (model, or the offline keyword
 *    parser), the code patch is written out as a diff, and the normal commit
 *    path charges the tokens.
 */
export class TerminalScene extends Phaser.Scene {
  private terminal!: Terminal;
  private selected = 0;
  private rows: Phaser.GameObjects.Text[] = [];
  private message!: Phaser.GameObjects.Text;
  private command!: Phaser.GameObjects.Text;
  private footer!: Phaser.GameObjects.Text;
  private diffOld!: Phaser.GameObjects.Text;
  private diffNew!: Phaser.GameObjects.Text;
  private mode: Mode = 'menu';
  private typed = '';
  private cursorOn = true;
  /** Bumped on close/cancel so a late reply is ignored. */
  private ticket = 0;

  constructor() {
    super(SCENES.TERMINAL);
  }

  create(data: { terminal: Terminal }): void {
    this.terminal = data.terminal;
    this.rows = [];
    this.mode = 'menu';
    this.typed = '';
    this.ticket += 1;
    const { config, current } = this.terminal.session;
    this.selected = (current + 1) % config.options.length;

    const height = 262 + config.options.length * ROW_H;
    const left = (GAME.WIDTH - PANEL_W) / 2;
    const top = Math.max(8, (GAME.HEIGHT - height) / 2);

    // Interactive backdrop so clicks never reach the scenes underneath.
    this.add
      .rectangle(0, 0, GAME.WIDTH, GAME.HEIGHT, 0x02050a, 0.7)
      .setOrigin(0)
      .setInteractive();
    this.add
      .rectangle(left, top, PANEL_W, height, 0x07111c, 0.97)
      .setOrigin(0)
      .setStrokeStyle(2, 0x38f8ff, 1);
    this.add.rectangle(left, top, PANEL_W, 30, 0x0e2a3c, 1).setOrigin(0);

    this.mono(left + 14, top + 15, `patch@decodify:~/${config.title}`, 13, '#9ff6ff').setOrigin(0, 0.5);
    this.mono(left + PANEL_W - 14, top + 15, `${gameState.coins} code tokens`, 13, '#ffe14d').setOrigin(1, 0.5);

    this.mono(left + 24, top + 44, '// running now', 12, '#5a7a8c');
    this.mono(left + 24, top + 62, renderCode(config, this.terminal.session.value), 19, '#ff7a99');
    this.mono(left + 24, top + 98, '// rewrite it as', 12, '#5a7a8c');

    config.options.forEach((option, i) => {
      const row = this.mono(left + 24, top + 118 + i * ROW_H, '', 15, '#dbe7ff')
        .setPadding(6, 5, 6, 5)
        .setFixedSize(PANEL_W - 48, ROW_H - 6)
        .setInteractive({ useHandCursor: true });
      row.on('pointerover', () => {
        if (this.mode === 'menu') this.select(i);
      });
      row.on('pointerdown', () => {
        if (this.mode === 'busy') return;
        this.leaveTyping();
        this.select(i);
        this.compile();
      });
      this.rows.push(row);
    });

    const cmdY = top + 126 + config.options.length * ROW_H;
    this.add.rectangle(left + 16, cmdY - 4, PANEL_W - 32, 30, 0x03101a, 1).setOrigin(0).setStrokeStyle(1, 0x1d4a5e, 1);
    this.command = this.mono(left + 26, cmdY + 11, '', 14, '#7ef2d0')
      .setOrigin(0, 0.5)
      .setInteractive({ useHandCursor: true })
      .on('pointerdown', () => this.enterTyping());
    this.diffOld = this.mono(left + 24, cmdY + 36, '', 13, '#ff7a99');
    this.diffNew = this.mono(left + 24, cmdY + 54, '', 13, '#5bff9c');
    this.message = this.mono(left + 24, top + height - 46, '', 12, '#ff8a8a').setWordWrapWidth(PANEL_W - 48);
    this.footer = this.mono(left + 24, top + height - 22, '', 12, '#7d95ab');

    this.select(this.selected);
    this.refreshCommand();

    this.input.keyboard?.on('keydown', (event: KeyboardEvent) => this.onKey(event));
    this.time.addEvent({
      delay: 450,
      loop: true,
      callback: () => {
        this.cursorOn = !this.cursorOn;
        this.refreshCommand();
      },
    });
    this.events.once('shutdown', () => {
      this.ticket += 1;
      input.setTyping(false);
    });
  }

  /* ------------------------------------------------------------ input */

  private onKey(event: KeyboardEvent): void {
    const key = event.key;
    if (this.mode === 'busy') {
      if (key === 'Escape') this.cancelBusy();
      return;
    }
    if (this.mode === 'typing') {
      if (key === 'Escape') this.leaveTyping();
      else if (key === 'Enter') void this.submit();
      else if (key === 'Backspace') this.typed = this.typed.slice(0, -1);
      else if (key.length === 1 && this.typed.length < MAX_TYPED) this.typed += key;
      this.refreshCommand();
      return;
    }
    switch (key) {
      case 'ArrowUp':
      case 'w':
      case 'W':
        this.select(this.selected - 1);
        break;
      case 'ArrowDown':
      case 's':
      case 'S':
        this.select(this.selected + 1);
        break;
      case 'Enter':
      case ' ':
        this.compile();
        break;
      case 'Escape':
      case 'e':
      case 'E':
        this.close();
        break;
      case 'r':
      case 'R':
        if (this.isShort()) this.restartLevel();
        break;
      case 't':
      case 'T':
      case '/':
      case 'Tab':
        event.preventDefault?.();
        this.enterTyping();
        break;
      default:
        if (/^[1-9]$/.test(key) && Number(key) <= this.rows.length) this.select(Number(key) - 1);
    }
  }

  private enterTyping(): void {
    if (this.mode !== 'menu') return;
    this.mode = 'typing';
    input.setTyping(true);
    this.message.setText('');
    this.refreshCommand();
  }

  private leaveTyping(): void {
    if (this.mode !== 'typing') return;
    this.mode = 'menu';
    this.typed = '';
    input.setTyping(false);
    this.refreshCommand();
  }

  private refreshCommand(): void {
    if (!this.command) return;
    const example = examplePhrase(this.terminal.session.config);
    if (this.mode === 'typing') {
      this.command.setText(`> ${this.typed}${this.cursorOn ? '▌' : ' '}`).setColor('#e8fbff');
      this.footer.setText('type in plain English    ENTER run    ESC back to menu');
    } else if (this.mode === 'menu') {
      this.command.setText(`> [T] tell the terminal in plain English, e.g. "${example}"`).setColor('#4f8f86');
      this.footer.setText('↑ ↓ select    ENTER compile    T type a command    ESC close');
    }
  }

  /* --------------------------------------------------------- plain text */

  private async submit(): Promise<void> {
    const text = this.typed.trim();
    if (!text) return;
    this.mode = 'busy';
    const ticket = ++this.ticket;
    const { config, current } = this.terminal.session;
    this.command.setText(`> ${text}`).setColor('#e8fbff');
    this.message
      .setColor('#9ff6ff')
      .setText(aiAvailable() ? 'ECHO is mapping that to this terminal…' : 'parsing (offline keyword parser)…');
    this.footer.setText('ESC cancel');

    const match = await interpretCommand(text, config, current);
    if (ticket !== this.ticket || !this.scene.isActive()) return;

    const via = match.source === 'ai' ? 'ECHO' : 'local parser';
    if (match.index === null) {
      bus.emit('sfx', { name: 'denied' });
      this.mode = 'typing';
      this.message.setColor('#ff8a8a').setText(`${via}: ${match.reason}`);
      this.refreshCommand();
      return;
    }
    const index = match.index;
    if (index === current) {
      this.backToTyping(`${via}: ${match.reason} (already running)`);
      return;
    }
    if (this.terminal.session.priceOf(index) > gameState.coins) {
      bus.emit('sfx', { name: 'denied' });
      this.select(index);
      this.mode = 'menu';
      input.setTyping(false);
      this.typed = '';
      this.refreshCommand();
      this.message.setColor('#ff8a8a').setText(`option ${index + 1}: ${this.shortText(index)}`);
      return;
    }

    this.select(index);
    this.message.setColor('#9ff6ff').setText(`${via}: ${match.reason}`);
    await this.writePatch(renderCode(config, this.terminal.session.value), renderCode(config, config.options[index].value), ticket);
    if (ticket !== this.ticket || !this.scene.isActive()) return;
    this.compile(index, true);
  }

  private backToTyping(text: string): void {
    bus.emit('sfx', { name: 'denied' });
    this.mode = 'typing';
    this.message.setColor('#ffd166').setText(text);
    this.refreshCommand();
  }

  /** Type out the diff: the old line removed, the new one added. */
  private writePatch(oldLine: string, newLine: string, ticket: number): Promise<void> {
    const a = `- ${oldLine}`;
    const b = `+ ${newLine}`;
    return new Promise((resolve) => {
      let shown = 0;
      const total = a.length + b.length;
      const timer = this.time.addEvent({
        delay: PATCH_CHAR_MS,
        loop: true,
        callback: () => {
          if (ticket !== this.ticket) {
            timer.remove();
            resolve();
            return;
          }
          shown += 1;
          this.diffOld.setText(a.slice(0, Math.min(shown, a.length)));
          this.diffNew.setText(shown > a.length ? b.slice(0, shown - a.length) : '');
          if (shown >= total) {
            timer.remove();
            this.time.delayedCall(320, () => resolve());
          }
        },
      });
    });
  }

  private cancelBusy(): void {
    this.ticket += 1;
    this.mode = 'menu';
    this.typed = '';
    input.setTyping(false);
    this.diffOld.setText('');
    this.diffNew.setText('');
    this.message.setColor('#ffd166').setText('cancelled.');
    this.refreshCommand();
  }

  /* --------------------------------------------------------------- menu */

  private mono(x: number, y: number, text: string, size: number, color: string): Phaser.GameObjects.Text {
    return this.add
      .text(x, y, text, { fontFamily: GAME.MONO, fontSize: `${size}px`, color })
      .setDepth(DEPTH.overlay);
  }

  private select(index: number): void {
    const { config, current } = this.terminal.session;
    const count = config.options.length;
    this.selected = (index + count) % count;

    this.rows.forEach((row, i) => {
      const option = config.options[i];
      const price = this.terminal.session.priceOf(i);
      const tag = i === current ? 'running' : price > 0 ? `${price} tokens` : 'free';
      const code = `${i === this.selected ? '>' : ' '} ${renderCode(config, option.value)}`;
      const note = option.note ? `  // ${option.note}` : '';
      row.setText(`${(code + note).padEnd(50, ' ')} [${tag}]`);
      row.setBackgroundColor(i === this.selected ? '#12435c' : '#0a1826');
      row.setColor(i === current ? '#6d8496' : price > gameState.coins ? '#c98a8a' : '#e8fbff');
    });
    if (this.mode === 'menu') this.message.setColor('#ff8a8a').setText(this.isShort() ? this.shortText(this.selected) : '');
  }

  private compile(index = this.selected, viaText = false): void {
    const scene = this.scene.get(SCENES.GAME) as GameScene;
    const outcome = scene.hack.commit(this.terminal, index, viaText);
    if (outcome === 'ok') {
      this.close();
      return;
    }
    bus.emit('sfx', { name: 'denied' });
    this.mode = 'menu';
    input.setTyping(false);
    this.refreshCommand();
    this.message
      .setColor('#ff8a8a')
      .setText(outcome === 'unaffordable' ? this.shortText(index) : 'note: that line is already running.');
  }

  /**
   * Message for an option Patch cannot pay for yet. Only a true dead end
   * (tokens carried + tokens still in the level < price) says to restart;
   * otherwise it points at the tokens that are still out there.
   */
  private shortText(index: number): string {
    const price = this.terminal.session.priceOf(index);
    const scene = this.scene.get(SCENES.GAME) as GameScene;
    const left = scene.groups?.coins?.countActive(true) ?? 0;
    if (gameState.coins + left < price) return SHORT_MESSAGE;
    return `Need ${price} tokens (${left} left in this level). Collect more first.`;
  }

  /** The highlighted option costs more than Patch is carrying. */
  private isShort(): boolean {
    return this.terminal.session.priceOf(this.selected) > gameState.coins;
  }

  /** Restarting refunds the wallet and puts the level's tokens back. */
  private restartLevel(): void {
    const game = this.scene.get(SCENES.GAME) as GameScene;
    input.setTyping(false);
    this.scene.start(SCENES.GAME, { levelId: game.levelDef.id });
  }

  private close(): void {
    this.ticket += 1;
    input.setTyping(false);
    input.clearTransient();
    this.scene.resume(SCENES.GAME);
    this.scene.stop();
  }
}
