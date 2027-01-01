// Specification: two changes of money that are under way in one story at once both end (SP-472,
// USG-306), here two changes of one attempt. Usage's one lock is switched off in these cases
// alone, so that the order of the locks that are left is what is tested.
import { afterAll, beforeAll, expect, test } from 'vitest';
import { illustrationGenerator, provision } from '../fixtures/harness.js';
import type { Harness } from '../fixtures/harness.js';
import { meet, PAIRS_OF_ONE_ATTEMPT } from '../fixtures/meeting-changes.js';

let h: Harness;
beforeAll(async () => {
  h = await provision({
    illustrations: { generator: illustrationGenerator({ delayMs: 0 }) },
  });
});
afterAll(async () => {
  await h.cleanup();
});

test.each(PAIRS_OF_ONE_ATTEMPT)(
  'SP-472 USG-306 $first and $next of one attempt both end, without a deadlock',
  async (pair) => {
    const met = await meet(h, pair, 'one payer');

    expect(met).toStrictEqual({ ends: ['committed'], thrown: [] });
  },
);
