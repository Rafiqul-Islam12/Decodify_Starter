import { describe, expect, it } from 'vitest';
import { SaveManager, type StorageLike } from '@/systems/SaveManager';

function memoryStorage(): StorageLike & { dump: () => Map<string, string> } {
  const data = new Map<string, string>();
  return {
    getItem: (key) => data.get(key) ?? null,
    setItem: (key, value) => void data.set(key, value),
    removeItem: (key) => void data.delete(key),
    dump: () => data,
  };
}

describe('SaveManager', () => {
  it('starts with only the first level unlocked', () => {
    const save = new SaveManager(memoryStorage());
    expect(save.isUnlocked('1-1')).toBe(true);
    expect(save.isUnlocked('1-2')).toBe(false);
  });

  it('persists unlocks across instances', () => {
    const storage = memoryStorage();
    const first = new SaveManager(storage);
    first.unlock('1-2');

    const second = new SaveManager(storage);
    expect(second.isUnlocked('1-2')).toBe(true);
  });

  it('keeps the best values, never the worst', () => {
    const save = new SaveManager(memoryStorage());
    save.recordBest('1-1', { coins: 10, score: 500 });
    save.recordBest('1-1', { coins: 4, score: 900 });

    expect(save.bestFor('1-1')).toEqual({ coins: 10, score: 900 });
  });

  it('resets to defaults', () => {
    const save = new SaveManager(memoryStorage());
    save.unlock('1-2');
    save.recordBest('1-1', { coins: 5, score: 50 });
    save.reset();

    expect(save.isUnlocked('1-2')).toBe(false);
    expect(save.bestFor('1-1')).toBeUndefined();
  });

  it('survives corrupt JSON', () => {
    const storage = memoryStorage();
    storage.setItem('decodify.save.v1', '{not json');
    const save = new SaveManager(storage);
    expect(save.isUnlocked('1-1')).toBe(true);
  });

  it('discards saves from an unknown version', () => {
    const storage = memoryStorage();
    storage.setItem('decodify.save.v1', JSON.stringify({ version: 99, unlocked: ['1-9'] }));
    const save = new SaveManager(storage);
    expect(save.isUnlocked('1-9')).toBe(false);
  });

  it('works with no storage at all (SSR / tests)', () => {
    const save = new SaveManager(null);
    expect(save.isUnlocked('1-1')).toBe(true);
    save.unlock('1-2');
    expect(save.isUnlocked('1-2')).toBe(true);
  });

  it('unlockAll unlocks every provided level id and persists', () => {
    const storage = memoryStorage();
    const first = new SaveManager(storage);
    first.unlockAll(['1-1', '1-2', '1-3']);

    const second = new SaveManager(storage);
    expect(second.isUnlocked('1-1')).toBe(true);
    expect(second.isUnlocked('1-2')).toBe(true);
    expect(second.isUnlocked('1-3')).toBe(true);
  });
});

describe('SaveManager best times and ghosts', () => {
  it('keeps the fastest time and the best rank', () => {
    const save = new SaveManager(null);
    expect(save.recordBest('1-1', { coins: 3, score: 30, timeMs: 50_000, rank: 'B' })).toBe(true);
    expect(save.recordBest('1-1', { coins: 1, score: 10, timeMs: 60_000, rank: 'S' })).toBe(false);
    expect(save.recordBest('1-1', { coins: 1, score: 10 })).toBe(false);
    expect(save.bestFor('1-1')).toEqual({ coins: 3, score: 30, timeMs: 50_000, rank: 'S' });
    expect(save.recordBest('1-1', { coins: 1, score: 10, timeMs: 40_000 })).toBe(true);
    expect(save.bestFor('1-1')?.timeMs).toBe(40_000);
  });

  it('stores and returns a ghost run', () => {
    const save = new SaveManager(null);
    expect(save.ghostFor('1-1')).toBeUndefined();
    save.saveGhost('1-1', { timeMs: 1000, points: [1, 2, 3, 4] });
    expect(save.ghostFor('1-1')?.points).toEqual([1, 2, 3, 4]);
  });
});
