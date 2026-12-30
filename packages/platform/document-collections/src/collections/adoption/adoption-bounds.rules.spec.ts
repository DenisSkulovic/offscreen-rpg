import { expect, test } from 'vitest';

import { MAX_GIVEN_BACK_PER_CALL } from './adoption-bounds.rules.js';

test('DC-186 one call gives back at most 100 records', () => {
  expect(MAX_GIVEN_BACK_PER_CALL).toBe(100);
});
