import { bus } from '@/core/EventBus';

export const REWINDS_PER_LEVEL = 3;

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
  /** Wallet when the current level was entered; restarting restores it. */
  private walletAtEntry = 0;

  startRun(levelId: string): void {
    this.lives = 3;
    this.coins = 0;
    this.score = 0;
    this.currentLevelId = '';
    this.startLevel(levelId);
  }

  /** Entering a new level keeps lives/score, resets per-level counters. */
  startLevel(levelId: string): void {
    // Restarting the same level refunds tokens spent at its terminals (and takes
    // back the ones picked up, since they reappear). No softlock, no farming.
    if (levelId === this.currentLevelId) this.coins = this.walletAtEntry;
    else this.walletAtEntry = this.coins;
    this.currentLevelId = levelId;
    this.levelCoins = 0;
    this.rewinds = REWINDS_PER_LEVEL;
    bus.emit('rewind:changed', { charges: this.rewinds });
  }

  /** Spend one rewind charge. Returns false when there are none left. */
  useRewind(): boolean {
    if (this.rewinds <= 0) return false;
    this.rewinds -= 1;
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
    bus.emit('coins:changed', { coins: this.coins });
    return true;
  }

  addScore(points: number): void {
    this.score += points;
    bus.emit('score:changed', { score: this.score });
  }

  /** Returns true when the player still has lives left. */
  loseLife(): boolean {
    this.lives = Math.max(0, this.lives - 1);
    bus.emit('lives:changed', { lives: this.lives });
    return this.lives > 0;
  }

  reset(): void {
    this.lives = 3;
    this.coins = 0;
    this.score = 0;
    this.levelCoins = 0;
    this.currentLevelId = '';
    this.rewinds = REWINDS_PER_LEVEL;
  }
}

export const gameState = new GameState();
