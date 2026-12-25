// Specification tests of what a supplier's record says of one call (MOD-22).
import assert from 'node:assert/strict';
import { test } from 'vitest';
import { record } from '../../../test/fixtures/provider.js';
import { judgeRecord, unavailable } from './charge-record.rules.js';
import type { ChargedCall } from './charge-record.types.js';

const CALL: ChargedCall = {
  effectId: 'gen-fixture-1',
  model: 'openai/gpt-4o-mini',
  host: 'openai',
};
const read = async (response: Response, call = CALL) =>
  judgeRecord(await response.text(), call);

test('MOD-22 the cost is the provider’s own text', async () => {
  for (const cost of ['0.0001230', '0', '1e-7']) {
    assert.deepEqual(await read(record({}, cost)), {
      kind: 'cost',
      costUsd: cost,
    });
  }
});

test('MOD-22 MOD-72 a cancelled, unfinished or uncounted call has its cost', async () => {
  for (const over of [
    { cancelled: true },
    { cancelled: undefined },
    { finish_reason: null },
    { native_tokens_prompt: undefined, native_tokens_completion: undefined },
  ]) {
    assert.equal((await read(record(over))).kind, 'cost');
  }
});

test('MOD-22 MOD-73 a record of another model or host is another identity, also when no host was recorded', async () => {
  assert.deepEqual(await read(record({ model: 'openai/other' })), {
    kind: 'other_identity',
    reason: 'model',
  });
  const otherHost = { kind: 'other_identity', reason: 'host' };
  assert.deepEqual(await read(record({ provider_name: 'Azure' })), otherHost);
  assert.deepEqual(await read(record(), { ...CALL, host: null }), otherHost);
  // A verified record name only; no case folding.
  assert.deepEqual(await read(record({ provider_name: 'openai' })), otherHost);
  assert.equal(
    (
      await read(record({ provider_name: 'Azure' }), {
        ...CALL,
        host: 'Azure',
      })
    ).kind,
    'cost',
  );
});

test('MOD-22 MOD-74 a record without a usable cost for this call is unavailable, with its reason', async () => {
  for (const [reason, response] of [
    ['byok', record({ is_byok: true })],
    ['byok', record({ is_byok: undefined })],
    ['other-record', record({ id: 'gen-other' })],
    ['incomplete', record({ id: undefined })],
    ['incomplete', record({ model: undefined })],
    ['incomplete', record({ provider_name: null })],
    ['no-cost', record({}, null)],
    ['no-cost', record({}, 'null')],
    ['invalid-cost', record({}, '"0.1"')],
    ['invalid-cost', record({}, '-0.1')],
    ['invalid-cost', record({}, `0.${'1'.repeat(70)}`)],
    ['malformed', new Response('{nope')],
    ['malformed', new Response('[]')],
    ['incomplete', new Response('{}')],
  ] as const) {
    assert.deepEqual(await read(response), unavailable(reason), reason);
  }
  assert.deepEqual(unavailable('x'), { kind: 'unavailable', reason: 'x' });
});
