/**
 * One global input abstraction: keyboard today, touch (and whatever you add)
 * behind the same four intents.
 *
 * Game code never asks "is Space down?" — it asks for the *intent*:
 * `input.left`, `input.right`, `input.jumpHeld`, `input.consumeJump()`.
 */

const LEFT_KEYS = ['ArrowLeft', 'KeyA'];
const RIGHT_KEYS = ['ArrowRight', 'KeyD'];
const DOWN_KEYS = ['ArrowDown', 'KeyS'];
const JUMP_KEYS = ['Space', 'KeyZ', 'KeyW', 'ArrowUp'];
const DASH_KEYS = ['ShiftLeft', 'ShiftRight'];
const REWIND_KEYS = ['KeyX'];
const NOCLIP_KEYS = ['KeyN'];

const CAPTURED = new Set([
  ...LEFT_KEYS,
  ...RIGHT_KEYS,
  ...DOWN_KEYS,
  ...JUMP_KEYS,
  ...DASH_KEYS,
  ...REWIND_KEYS,
  ...NOCLIP_KEYS,
]);

export type TouchAction = 'left' | 'right' | 'jump' | 'dash' | 'rewind' | 'interact';

class InputManager {
  private held = new Set<string>();
  private jumpQueued = false;
  private dashQueued = false;
  private rewindQueued = false;
  private noclipQueued = false;
  private interactQueued = false;
  private touch = { left: false, right: false, jump: false };
  /** While true (typing into a terminal), gameplay keys are not captured. */
  private typing = false;

  constructor() {
    if (typeof window === 'undefined') return;
    window.addEventListener('keydown', this.onKeyDown, { passive: false });
    window.addEventListener('keyup', this.onKeyUp);
    window.addEventListener('blur', this.onBlur);
  }

  private onKeyDown = (event: KeyboardEvent): void => {
    if (this.typing) return;
    if (CAPTURED.has(event.code)) {
      event.preventDefault();
      if (event.repeat) return;
      this.held.add(event.code);
      if (JUMP_KEYS.includes(event.code)) this.jumpQueued = true;
      if (DASH_KEYS.includes(event.code)) this.dashQueued = true;
      if (REWIND_KEYS.includes(event.code)) this.rewindQueued = true;
      if (NOCLIP_KEYS.includes(event.code)) this.noclipQueued = true;
    }
  };

  private onKeyUp = (event: KeyboardEvent): void => {
    if (CAPTURED.has(event.code)) {
      event.preventDefault();
      this.held.delete(event.code);
    }
  };

  private onBlur = (): void => {
    this.held.clear();
    this.touch.left = this.touch.right = this.touch.jump = false;
  };

  get left(): boolean {
    return this.touch.left || LEFT_KEYS.some((k) => this.held.has(k));
  }

  get right(): boolean {
    return this.touch.right || RIGHT_KEYS.some((k) => this.held.has(k));
  }

  get down(): boolean {
    return DOWN_KEYS.some((k) => this.held.has(k));
  }

  /** True while a jump button is held — used for variable jump height. */
  get jumpHeld(): boolean {
    return this.touch.jump || JUMP_KEYS.some((k) => this.held.has(k));
  }

  /**
   * Returns true exactly once per jump press. The player calls this every
   * frame; the result feeds the jump buffer.
   */
  consumeJump(): boolean {
    if (!this.jumpQueued) return false;
    this.jumpQueued = false;
    return true;
  }

  /** Returns true exactly once per dash press (Shift). */
  consumeDash(): boolean {
    if (!this.dashQueued) return false;
    this.dashQueued = false;
    return true;
  }

  /** Returns true exactly once per rewind press (X). */
  consumeRewind(): boolean {
    if (!this.rewindQueued) return false;
    this.rewindQueued = false;
    return true;
  }

  /** Returns true exactly once per noclip press (N). */
  consumeNoclip(): boolean {
    if (!this.noclipQueued) return false;
    this.noclipQueued = false;
    return true;
  }

  /** Returns true exactly once per touch "E" (open the terminal in reach). */
  consumeInteract(): boolean {
    if (!this.interactQueued) return false;
    this.interactQueued = false;
    return true;
  }

  /** Called by on-screen touch buttons. */
  setTouch(action: TouchAction, down: boolean): void {
    if (action === 'left' || action === 'right' || action === 'jump') this.touch[action] = down;
    if (!down) return;
    if (action === 'jump') this.jumpQueued = true;
    if (action === 'dash') this.dashQueued = true;
    if (action === 'rewind') this.rewindQueued = true;
    if (action === 'interact') this.interactQueued = true;
  }

  /**
   * Text entry mode (the Patch Terminal command line): letters are text, not
   * moves, and global toggles (C, M) stand down. Held keys are dropped.
   */
  setTyping(on: boolean): void {
    this.typing = on;
    this.held.clear();
    this.clearTransient();
  }

  get isTyping(): boolean {
    return this.typing;
  }

  /** Drop transient state between levels so a held key does not leak. */
  clearTransient(): void {
    this.jumpQueued = false;
    this.dashQueued = false;
    this.rewindQueued = false;
    this.noclipQueued = false;
    this.interactQueued = false;
  }

  destroy(): void {
    if (typeof window === 'undefined') return;
    window.removeEventListener('keydown', this.onKeyDown);
    window.removeEventListener('keyup', this.onKeyUp);
    window.removeEventListener('blur', this.onBlur);
  }
}

export const input = new InputManager();
