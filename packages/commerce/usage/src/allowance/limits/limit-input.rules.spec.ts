import { expect, test } from 'vitest';
import { hasValidDuration } from './limit-input.rules.js';

test.each([
  { minutes: 59, valid: false },
  { minutes: 60, valid: true },
  { minutes: 527_040, valid: true },
  { minutes: 527_041, valid: false },
  { minutes: null, valid: false },
])(
  'USG-268 whether an elapsed window of an account may last $minutes minutes: $valid',
  ({ minutes, valid }) => {
    const window = {
      window: 'elapsed',
      accountId: 'account',
      durationMinutes: minutes,
    };

    expect(hasValidDuration(window)).toBe(valid);
  },
);

test('USG-91 the platform has no elapsed window', () => {
  const window = { window: 'elapsed', accountId: null, durationMinutes: 60 };

  expect(hasValidDuration(window)).toBe(false);
});

test.each([
  { window: 'lifetime', accountId: null },
  { window: 'day', accountId: null },
  { window: 'week', accountId: 'account' },
  { window: 'month', accountId: 'account' },
])(
  'USG-85 a $window limit has no duration and is refused with one',
  ({ window, accountId }) => {
    const without = { window, accountId, durationMinutes: null };

    expect(hasValidDuration(without)).toBe(true);
    expect(hasValidDuration({ ...without, durationMinutes: 60 })).toBe(false);
  },
);
