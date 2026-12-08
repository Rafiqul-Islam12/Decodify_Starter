import { describe, expect, it } from 'vitest';
import { bus } from '@/core/EventBus';
import { REWINDS_PER_LEVEL, gameState } from '@/systems/GameState';

describe('gameState rewind charges', () => {
  it('starts each level attempt with a full set of charges', () => {
    gameState.startRun('1-1');
    expect(gameState.rewinds).toBe(REWINDS_PER_LEVEL);
  });

  it('spends charges and refuses when empty', () => {
    gameState.startLevel('1-1');
    const seen: number[] = [];
    const off = bus.on('rewind:changed', ({ charges }) => seen.push(charges));

    for (let i = 0; i < REWINDS_PER_LEVEL; i++) expect(gameState.useRewind()).toBe(true);
    expect(gameState.useRewind()).toBe(false);
    expect(gameState.rewinds).toBe(0);
    expect(seen).toEqual([2, 1, 0]);

    off();
  });

  it('refills on the next level attempt', () => {
    gameState.startLevel('1-1');
    gameState.useRewind();
    gameState.startLevel('1-1');
    expect(gameState.rewinds).toBe(REWINDS_PER_LEVEL);
  });
});

describe('gameState code tokens', () => {
  it('spends only what is in the wallet', () => {
    gameState.startRun('1-3');
    gameState.addCoin();
    gameState.addCoin();
    expect(gameState.spendTokens(3)).toBe(false);
    expect(gameState.spendTokens(2)).toBe(true);
    expect(gameState.coins).toBe(0);
  });

  it('restores the wallet when the same level is restarted', () => {
    gameState.startRun('1-3');
    gameState.addCoin();
    gameState.startLevel('1-4');
    gameState.addCoin();
    gameState.spendTokens(2);
    gameState.startLevel('1-4');
    expect(gameState.coins).toBe(1);
  });
});
