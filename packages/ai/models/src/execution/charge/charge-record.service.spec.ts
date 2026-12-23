// Specification tests of one read of the provider's record of an earlier call (MOD-22, MOD-24, MOD-31, MOD-38),
// with the transport's record read replaced.
import assert from 'node:assert/strict';
import test from 'node:test';
import { record } from '../../../test/fixtures/provider.js';
import { ChargeRecordService } from './charge-record.service.js';

const CALL = {
  effectId: 'gen-fixture-1',
  model: 'openai/gpt-4o-mini',
  host: 'openai',
};
const unavailable = (reason: string) => ({ kind: 'unavailable', reason });

function service(
  answer: (
    signal: AbortSignal,
  ) => Response | Promise<Response> | undefined = () => record(),
) {
  const asked: { id: string; signal: AbortSignal }[] = [];
  const charges = new ChargeRecordService({
    supplier: 'scripted',
    readGeneration: (id, signal) => {
      asked.push({ id, signal });
      const answered = answer(signal);
      return answered && Promise.resolve(answered);
    },
  });
  const read = (signal = new AbortController().signal) =>
    charges.readCharge(CALL, signal);
  return { charges, asked, read };
}

/** A body of the record with `size` bytes in all, saying whether it was cancelled. */
async function recordOfSize(size: number): Promise<Response> {
  const json = await record().text();
  return new Response(json + ' '.repeat(size - Buffer.byteLength(json)));
}

test('MOD-38 the service reports the supplier of its transport', () => {
  assert.equal(service().charges.supplier, 'scripted');
});

test('MOD-22 MOD-24 the record of the call’s effect id is read once and judged against the call', async () => {
  const { read, asked } = service();
  assert.deepEqual(await read(), { kind: 'cost', costUsd: '0.000123' });
  assert.deepEqual(
    asked.map((one) => one.id),
    ['gen-fixture-1'],
  );
});

test('MOD-24 a failed read is unavailable, asked once and never thrown', async () => {
  for (const [reason, answer] of [
    ['http-404', () => new Response('{}', { status: 404 })],
    ['http-503', () => new Response(null, { status: 503 })],
    ['http-401', () => new Response('{}', { status: 401 })],
    ['read-failed', () => Promise.reject(new Error('network down'))],
    ['no-provider', () => undefined],
    ['malformed', () => new Response(Uint8Array.of(0xff))],
    ['malformed', () => new Response(null)],
  ] as const) {
    const { read, asked } = service(answer);
    assert.deepEqual(await read(), unavailable(reason), reason);
    assert.equal(asked.length, 1, reason);
  }
});

test('MOD-24 the body of a refused read is cancelled, not read', async () => {
  let cancelled = false;
  const body = new ReadableStream({
    cancel() {
      cancelled = true;
    },
  });
  const { read } = service(() => new Response(body, { status: 500 }));
  assert.deepEqual(await read(), unavailable('http-500'));
  assert.equal(cancelled, true);
});

test('MOD-31 the caller’s abort ends the read, and so does the request bound of 5 s', async (context) => {
  const bound = new AbortController();
  const timeout = context.mock.method(
    AbortSignal,
    'timeout',
    () => bound.signal,
  );
  for (const controller of [new AbortController(), bound]) {
    const { read } = service(
      (signal) =>
        new Promise((_resolve, reject) => {
          signal.addEventListener('abort', () => {
            reject(new Error('aborted'));
          });
        }),
    );
    const caller = controller === bound ? new AbortController() : controller;
    const pending = read(caller.signal);
    controller.abort();
    assert.deepEqual(await pending, unavailable('read-failed'));
  }
  assert.deepEqual(
    timeout.mock.calls.map((one) => one.arguments),
    [[5_000], [5_000]],
  );
});

test('MOD-31 a record of 64 KiB is read and a byte more is not taken', async () => {
  const at = await recordOfSize(65_536);
  assert.equal((await service(() => at).read()).kind, 'cost');
  const over = await recordOfSize(65_537);
  assert.deepEqual(await service(() => over).read(), unavailable('too-large'));
});
