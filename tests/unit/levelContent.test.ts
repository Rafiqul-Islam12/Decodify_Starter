import { describe, expect, it } from 'vitest';
import { SECRET_LEVEL, allLevels } from '@/levels/worlds';

describe('shipped level content', () => {
  const levels = [...allLevels(), SECRET_LEVEL];

  it.each(levels.map((level) => [level.id, level] as const))(
    'level %s has a checkpoint, terminal, comment, secret and three hints',
    (_id, level) => {
      const types = new Set((level.objects ?? []).map((o) => o.type));
      expect([...types]).toEqual(
        expect.arrayContaining(['checkpoint', 'terminal', 'dev.comment', 'fake.wall']),
      );
      expect(level.hints).toHaveLength(3);
      expect(level.hints?.every((hint) => hint.length > 0)).toBe(true);
    },
  );
});
