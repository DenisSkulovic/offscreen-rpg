// What the repository decides itself; its queries are proven on PostgreSQL.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { scriptedDatabase } from '@offscreen/db/testing';
import { EventRepository } from './event.repository.js';

test('BIL-13 an event already stored is told from a new one', async () => {
  for (const [answer, isNew] of [
    [[{ stripe_event_id: 'evt_1' }], true],
    [[], false],
  ] as const) {
    const { db } = scriptedDatabase([
      { statement: /^insert into "billing_event"/, answer },
    ]);
    const stored = await new EventRepository(db).insert({
      stripeEventId: 'evt_1',
      type: 'invoice.paid',
      objectId: 'in_1',
      stripeCreatedAt: new Date(0),
    });
    assert.equal(stored, isNew);
  }
});

test('BIL-14 only the last failed attempt marks the event processed', async () => {
  for (const final of [false, true]) {
    const { db, statements } = scriptedDatabase([
      { statement: /^update "billing_event" set/ },
    ]);
    await new EventRepository(db).releaseWithError('evt_1', {
      code: 'api_error',
      final,
    });
    const [update] = statements;
    assert.equal(update?.text.includes('"processed_at" = now()'), final);
    assert.equal(update.values.includes('failed'), final);
    assert.ok(update.values.includes('api_error'));
    assert.ok(update.values.includes('evt_1'));
  }
});
