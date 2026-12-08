import { bus } from '@/core/EventBus';

export const REWINDS_PER_LEVEL = 3;

/** Run stats for one level, kept across restarts of that level. */
export interface LevelStats {
  /** Lives lost in this level since it was entered (survives restarts). */
  deaths: number;
  /** Rewind charges spent. */
  rewinds: number;
  /** Tokens paid at terminals. */
  tokensSpent: number;
  /** Terminals compiled (menu or plain English). */
  terminals: number;
  /** Assist mode was switched on while playing this level. */
  assisted: boolean;
}

function freshStats(): LevelStats {
  return { deaths: 0, rewinds: 0, tokensSpent: 0, terminals: 0, assisted: false };
}

/**
 * Run state that must survive a scene restart: lives, coins, score.
 *
 * Kept as a module singleton on purpose — restarting the GameScene (death,
 * retry) should not wipe the run.
 */
class GameState {
  lives = 3;
  /** Coins collected across the whole run (shown in the HUD). */
  coins = 0;
  score = 0;
  /** Coins collected in the current level (saved as the level best). */
  levelCoins = 0;
  currentLevelId = '';
  /** Rewind charges left in this attempt at the level. */
  rewinds = REWINDS_PER_LEVEL;
  /** Time of the current attempt, ms (resets when the level restarts). */
  attemptMs = 0;
  /** Lives lost over the whole run. */
  runDeaths = 0;
  /** Total play time of the run, ms (all attempts). */
  runMs = 0;
  /** Levels cleared in this run (for the ending summary). */
  cleared: string[] = [];
  /** Per-level stats for the current level. */
  stats: LevelStats = freshStats();
  /** Infinite lives (assist mode). */
  infiniteLives = false;
  /** Wallet when the current level was entered; restarting restores it. */
  private walletAtEntry = 0;
  /** True the first time a level is entered (not on a restart). */
  freshEntry = true;

  startRun(levelId: string): void {
    this.lives = 3;
    this.coins = 0;
    this.score = 0;
    this.runDeaths = 0;
    this.runMs = 0;
    this.cleared = [];
    this.currentLevelId = '';
    this.startLevel(levelId);
  }

  /** Entering a new level keeps lives/score, resets per-level counters. */
  startLevel(levelId: string): void {
    // Restarting the same level refunds tokens spent at its terminals (and takes
    // back the ones picked up, since they reappear). No softlock, no farming.
    const restart = levelId === this.currentLevelId;
    if (restart) this.coins = this.walletAtEntry;
    else {
      this.walletAtEntry = this.coins;
      this.stats = freshStats();
    }
    this.freshEntry = !restart;
    this.currentLevelId = levelId;
    this.levelCoins = 0;
    this.attemptMs = 0;
    this.rewinds = REWINDS_PER_LEVEL;
    if (this.infiniteLives) this.stats.assisted = true;
    bus.emit('rewind:changed', { charges: this.rewinds });
  }

  /** Called every frame the level is actually running. */
  tick(deltaMs: number): void {
    this.attemptMs += deltaMs;
    this.runMs += deltaMs;
  }

  /** Spend one rewind charge. Returns false when there are none left. */
  useRewind(): boolean {
    if (this.rewinds <= 0) return false;
    this.rewinds -= 1;
    this.stats.rewinds += 1;
    bus.emit('rewind:changed', { charges: this.rewinds });
    return true;
  }

  addCoin(): void {
    this.coins += 1;
    this.levelCoins += 1;
    this.addScore(10);
    bus.emit('coins:changed', { coins: this.coins });
  }

  /** Pay at a terminal. Coins are the code tokens. */
  spendTokens(amount: number): boolean {
    if (amount < 0 || amount > this.coins) return false;
    this.coins -= amount;
    this.stats.tokensSpent += amount;
    bus.emit('coins:changed', { coins: this.coins });
    return true;
  }

  addScore(points: number): void {
    this.score += points;
    bus.emit('score:changed', { score: this.score });
  }

  /** Returns true when the player still has lives left. */
  loseLife(): boolean {
    this.stats.deaths += 1;
    this.runDeaths += 1;
    if (this.infiniteLives) {
      this.stats.assisted = true;
      bus.emit('lives:changed', { lives: this.lives });
      return true;
    }
    this.lives = Math.max(0, this.lives - 1);
    bus.emit('lives:changed', { lives: this.lives });
    return this.lives > 0;
  }

  /** Assist mode toggled: infinite lives, and the level is marked assisted. */
  setInfiniteLives(on: boolean): void {
    this.infiniteLives = on;
    if (on) this.stats.assisted = true;
    bus.emit('lives:changed', { lives: this.lives });
  }

  reset(): void {
    this.lives = 3;
    this.coins = 0;
    this.score = 0;
    this.levelCoins = 0;
    this.currentLevelId = '';
    this.rewinds = REWINDS_PER_LEVEL;
    this.attemptMs = 0;
    this.runDeaths = 0;
    this.runMs = 0;
    this.cleared = [];
    this.stats = freshStats();
  }
}

export const gameState = new GameState();
