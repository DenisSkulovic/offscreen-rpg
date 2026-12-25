// What the repository decides itself; its queries are proven on PostgreSQL.
import { scriptedDatabase } from '@offscreen/db/testing';
import { expect, test } from 'vitest';
import { EventRepository } from './event.repository.js';

test.each([
  { found: 'new', answer: [{ stripe_event_id: 'evt_1' }], isNew: true },
  { found: 'already stored', answer: [], isNew: false },
])(
  'BIL-80 an event that is $found is told as such',
  async ({ answer, isNew }) => {
    const { db } = scriptedDatabase([
      { statement: /^insert into "billing_event"/, answer },
    ]);

    const stored = await new EventRepository().insert(db, {
      stripeEventId: 'evt_1',
      type: 'invoice.paid',
      objectId: 'in_1',
      stripeCreatedAt: new Date(0),
    });

    expect(stored).toBe(isNew);
  },
);

test('BIL-86 BIL-87 an attempt that is not the last releases the claim with its code and leaves the event unprocessed', async () => {
  const { db, statements } = scriptedDatabase([
    { statement: /^update "billing_event" set/ },
  ]);

  await new EventRepository().releaseWithError(db, 'evt_1', {
    code: 'api_error',
    isFinal: false,
  });

  expect(statements[0]?.text).toMatch(
    /set "claimed_at" = \$1, "last_error" = \$2 where/,
  );
  expect(statements[0]?.values).toStrictEqual([null, 'api_error', 'evt_1']);
});

test('BIL-87 BIL-88 the last attempt marks the event processed as failed, with its code', async () => {
  const { db, statements } = scriptedDatabase([
    { statement: /^update "billing_event" set/ },
  ]);

  await new EventRepository().releaseWithError(db, 'evt_1', {
    code: 'api_error',
    isFinal: true,
  });

  expect(statements[0]?.text).toContain('"processed_at" = now()');
  expect(statements[0]?.values).toStrictEqual([
    null,
    'api_error',
    'failed',
    'evt_1',
  ]);
});
