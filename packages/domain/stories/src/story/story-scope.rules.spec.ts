// Specification: the scope a story manages its Library in (STY-72).
import { expect, test } from 'vitest';
import { toStoryScope } from './story-scope.rules.js';

test('STY-72 the scope of a story names that story', () => {
  const scope = toStoryScope('00000000-0000-4000-8000-000000000001');

  expect(scope).toBe('story:00000000-0000-4000-8000-000000000001');
});
