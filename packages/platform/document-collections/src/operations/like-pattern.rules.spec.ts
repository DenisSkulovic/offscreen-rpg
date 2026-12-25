import { expect, test } from 'vitest';
import { likeContains } from './like-pattern.rules.js';

test.each([
  { text: '100%_a\\b', pattern: '%100\\%\\_a\\\\b%' },
  { text: 'plain', pattern: '%plain%' },
])('DC-51 DC-102 "$text" is matched literally', ({ text, pattern }) => {
  expect(likeContains(text)).toBe(pattern);
});
