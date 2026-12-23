// What the repository decides itself; its queries are proven on PostgreSQL.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { scriptedDatabase } from '@offscreen/db/testing';
import { CheckoutRepository } from './checkout.repository.js';

async function written(
  failure: Parameters<CheckoutRepository['recordFailure']>[1],
) {
  const { db, statements } = scriptedDatabase([
    { statement: /^update "billing_operation" set/ },
  ]);
  await new CheckoutRepository(db).recordFailure('op_1', failure);
  const [update] = statements;
  assert.ok(update);
  return update;
}

test('BIL-8 an unknown outcome is noted on the operation without moving it', async () => {
  const update = await written({ state: null, errorCode: 'api_error' });
  assert.ok(!update.text.includes('set "state"'));
  assert.ok(update.values.includes('api_error'));
});

test('BIL-8 a failure that moves the operation records its error, when it has one', async () => {
  const failed = await written({ state: 'failed', errorCode: 'card_declined' });
  assert.match(failed.text, /set "state" = \$1, "error_code" = \$2/);
  assert.deepEqual(failed.values.slice(0, 2), ['failed', 'card_declined']);
  const abandoned = await written({ state: 'abandoned', errorCode: null });
  assert.ok(!abandoned.text.includes('"error_code"'));
  assert.equal(abandoned.values[0], 'abandoned');
});
