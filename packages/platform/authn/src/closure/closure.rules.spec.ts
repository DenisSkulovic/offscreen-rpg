import { expect, test } from 'vitest';

import { isRestorable, restorableUntil } from './closure.rules.js';

/** A change of clocks in Europe lies between the two days; the window does not move with it. */
const CLOSED_AT = new Date('2026-10-20T10:00:00.000Z');

test('AN-120 an account can be restored until 30 times 24 hours after it was closed', () => {
  expect(restorableUntil(CLOSED_AT)).toStrictEqual(
    new Date('2026-11-19T10:00:00.000Z'),
  );
});

test('AN-121 AN-122 the last moment still restores, and nothing later does', () => {
  const last = restorableUntil(CLOSED_AT);
  expect(isRestorable(CLOSED_AT, last)).toBe(true);
  expect(isRestorable(CLOSED_AT, new Date(last.getTime() + 1))).toBe(false);
});
