import { describe, expect, it } from 'vitest';
import { SECRET_LEVEL, allLevels } from '@/levels/worlds';
import { tokenShortfalls } from '@/systems/tokenBudget';

describe('code token budget', () => {
  const hackable = [...allLevels(), SECRET_LEVEL].filter((l) =>
    l.objects?.some((o) => o.type === 'terminal'),
  );

  it.each(hackable.map((level) => [level.id, level] as const))(
    'level %s places enough tokens before every terminal',
    (_id, level) => {
      expect(tokenShortfalls(level)).toEqual([]);
    },
  );
});
