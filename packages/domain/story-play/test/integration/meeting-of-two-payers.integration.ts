// Specification: two changes of money that are under way in one story at once both end (SP-472,
// USG-305, USG-306), here two changes that two people pay. Usage's one lock is switched off in these cases
// alone, so that the order of the locks that are left is what is tested.
import { afterAll, beforeAll, expect, test } from 'vitest';
import { illustrationGenerator, provision } from '../fixtures/harness.js';
import type { Harness } from '../fixtures/harness.js';
import {
  meet,
  meetHalfway,
  MeetingChanges,
  OTHER_PAIRS,
  shareStory,
} from '../fixtures/meeting-changes.js';

let h: Harness;
beforeAll(async () => {
  h = await provision({
    illustrations: { generator: illustrationGenerator({ delayMs: 0 }) },
  });
});
afterAll(async () => {
  await h.cleanup();
});

test.each(OTHER_PAIRS)(
  'SP-472 USG-305 USG-306 $first and $next of two payers both end, without a deadlock',
  async (pair) => {
    const met = await meet(h, pair, 'two payers');

    expect(met).toStrictEqual({ ends: ['committed'], thrown: [] });
  },
);

test('SP-472 SP-131 USG-304 an erasure that waits for the step of a new payer begins again and ends that step too', async () => {
  const { storyId, member } = await shareStory(h);
  const changes = new MeetingChanges(h, storyId);

  await meetHalfway(
    h,
    await changes.prepare('choice', member, 1),
    await changes.prepare('erasure', member, 1),
  );

  const attempts = await h.rows(
    `
      SELECT
        attempt.actor_id,
        attempt.state,
        operation.outcome
      FROM
        story_attempt AS attempt
        INNER JOIN usage_operation AS operation ON operation.id = attempt.operation_id
      WHERE
        attempt.story_id = $1
        AND attempt.actor_id = $2
    `,
    [storyId, member.userId],
  );
  expect(attempts).toStrictEqual([
    { actor_id: member.userId, state: 'failed', outcome: 'failed' },
  ]);
});
