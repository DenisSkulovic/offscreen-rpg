// Specification: one read of the provider's record of an earlier call (MOD-22, MOD-24, MOD-31),
// through the real live transport over the synthetic provider.
import assert from 'node:assert/strict';
import test from 'node:test';
import {
  answer,
  BOUNDS,
  CAPS,
  GENERATION_ID,
  KEY,
  MODEL,
  reads,
  record,
  ROUTING,
} from '../fixtures/provider.ts';
import { createModelServices } from '../../dist/execution/index.js';
import { ChargeRecordService } from '../../dist/execution/charge/charge-record.service.js';

const CALL = { effectId: GENERATION_ID, model: MODEL, host: 'openai' };
const live = createModelServices({
  transport: { ...BOUNDS, kind: 'live', apiKey: KEY },
  model: MODEL,
  routing: ROUTING,
  caps: CAPS,
}).charges;

const read = (
  response: () => Response | Promise<Response>,
  call: Omit<typeof CALL, 'host'> & { host: string | null } = CALL,
) => {
  answer(() => new Response(null, { status: 500 }), response);
  return live.readCharge(call, new AbortController().signal);
};
const unavailable = (reason: string) => ({ kind: 'unavailable', reason });

test('MOD-22 the record is read once, with the credential, and its cost is the provider’s own text', async () => {
  assert.deepEqual(await read(() => record({}, '0.0001230')), {
    kind: 'cost',
    costUsd: '0.0001230',
  });
  const [seen, ...more] = reads();
  assert.equal(more.length, 0);
  assert.match(seen?.url ?? '', /generation\?id=gen-fixture-1$/);
  assert.equal(seen?.headers.get('authorization'), `Bearer ${KEY}`);
});

test('MOD-22 a cancelled, unfinished or uncounted call has its cost, and a zero is a cost', async () => {
  for (const over of [
    { cancelled: true },
    { cancelled: undefined },
    { finish_reason: null },
    { native_tokens_prompt: undefined, native_tokens_completion: undefined },
  ]) {
    assert.equal((await read(() => record(over))).kind, 'cost');
  }
  assert.deepEqual(await read(() => record({}, '0')), {
    kind: 'cost',
    costUsd: '0',
  });
});

test('MOD-22 a record of another model or host is another identity, also when no host was recorded', async () => {
  assert.deepEqual(await read(() => record({ model: 'openai/other' })), {
    kind: 'other_identity',
    reason: 'model',
  });
  for (const answered of [
    await read(() => record({ provider_name: 'Azure' })),
    await read(() => record(), { ...CALL, host: null }),
  ]) {
    assert.deepEqual(answered, { kind: 'other_identity', reason: 'host' });
  }
});

test('MOD-22 a record without a usable cost for this call is unavailable, with its reason', async () => {
  for (const [reason, response] of [
    ['byok', record({ is_byok: true })],
    ['byok', record({ is_byok: undefined })],
    ['other-record', record({ id: 'gen-other' })],
    ['incomplete', record({ model: undefined })],
    ['incomplete', record({ provider_name: null })],
    ['no-cost', record({}, null)],
    ['no-cost', record({}, 'null')],
    ['invalid-cost', record({}, '"0.1"')],
    ['invalid-cost', record({}, '-0.1')],
    ['invalid-cost', record({}, `0.${'1'.repeat(70)}`)],
    ['malformed', new Response('{nope')],
    ['malformed', new Response('[]')],
    ['malformed', new Response(Uint8Array.of(0xff))],
    ['incomplete', new Response('{}')],
  ] as const) {
    assert.deepEqual(await read(() => response), unavailable(reason));
  }
});

test('MOD-24 a failed read is unavailable, asked once and never thrown', async () => {
  for (const [reason, response] of [
    ['http-404', () => new Response('{}', { status: 404 })],
    ['http-503', () => new Response('{}', { status: 503 })],
    ['http-401', () => new Response('{}', { status: 401 })],
    ['read-failed', () => Promise.reject(new Error('network down'))],
  ] as const) {
    assert.deepEqual(await read(response), unavailable(reason));
    assert.equal(reads().length, 1, reason);
  }
  assert.deepEqual(
    await new ChargeRecordService({
      supplier: 'scripted',
      readGeneration: () => undefined,
    }).readCharge(CALL, new AbortController().signal),
    unavailable('no-provider'),
  );
});

test('MOD-31 an abort ends the read, and a record above the bound is not taken', async () => {
  const controller = new AbortController();
  const pending = new ChargeRecordService({
    supplier: 'scripted',
    readGeneration: (_id, signal) =>
      new Promise((_resolve, reject) => {
        signal.addEventListener('abort', () => {
          reject(new Error('aborted'));
        });
      }),
  }).readCharge(CALL, controller.signal);
  controller.abort();
  assert.deepEqual(await pending, unavailable('read-failed'));
  assert.deepEqual(
    await read(() => record({ padding: 'x'.repeat(70 * 1024) })),
    unavailable('too-large'),
  );
});
