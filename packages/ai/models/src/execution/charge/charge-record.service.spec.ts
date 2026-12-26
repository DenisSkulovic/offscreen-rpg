import { expect, test, vi } from 'vitest';
import { record } from '../../../test/fixtures/provider.js';
import { ChargeRecordService } from './charge-record.service.js';

const CALL = {
  effectId: 'gen-fixture-1',
  model: 'openai/gpt-4o-mini',
  host: 'openai',
};
const NEVER = new AbortController().signal;

type Answer = (signal: AbortSignal) => Response | Promise<Response> | undefined;

/** The service over a transport whose record read gives `answer`. */
function setup(answer: Answer = () => record()) {
  const asked: string[] = [];
  const chargeRecordService = new ChargeRecordService({
    supplier: 'scripted',
    findGeneration: async (id, signal) => {
      asked.push(id);
      return await answer(signal);
    },
  });
  return { chargeRecordService, asked };
}

/** An answer that ends only when its signal aborts. */
async function untilAborted(signal: AbortSignal): Promise<Response> {
  return await new Promise((_resolve, reject) => {
    signal.addEventListener('abort', () => {
      reject(new Error('aborted'));
    });
  });
}

/** A record padded with spaces to `size` bytes. */
async function makePaddedRecord(size: number): Promise<Response> {
  const text = await record().text();
  return new Response(text.padEnd(size, ' '));
}

test('MOD-38 the service reports the supplier of its transport', () => {
  const { chargeRecordService } = setup();

  const { supplier } = chargeRecordService;

  expect(supplier).toBe('scripted');
});

test("MOD-22 MOD-24 the record of the call's effect id is read once and judged against the call", async () => {
  const { chargeRecordService, asked } = setup();

  const answer = await chargeRecordService.resolveCharge(CALL, NEVER);

  expect(answer).toStrictEqual({ kind: 'cost', costUsd: '0.000123' });
  expect(asked).toStrictEqual(['gen-fixture-1']);
});

test('MOD-73 a record of another model than the call is another identity', async () => {
  const { chargeRecordService } = setup(() => record({ model: 'other' }));

  const answer = await chargeRecordService.resolveCharge(CALL, NEVER);

  expect(answer).toStrictEqual({ kind: 'other_identity', code: 'model' });
});

test('MOD-74 MOD-133 a transport without a provider to ask answers no_provider', async () => {
  const { chargeRecordService } = setup(() => undefined);

  const answer = await chargeRecordService.resolveCharge(CALL, NEVER);

  expect(answer).toStrictEqual({ kind: 'unavailable', code: 'no_provider' });
});

test.each([
  { status: 401, body: '{}' },
  { status: 404, body: '{}' },
  { status: 503, body: null },
])(
  'MOD-24 MOD-74 MOD-133 a read answered with $status is an http_error, asked once',
  async ({ status, body }) => {
    const { chargeRecordService, asked } = setup(
      () => new Response(body, { status }),
    );

    const answer = await chargeRecordService.resolveCharge(CALL, NEVER);

    expect(answer).toStrictEqual({
      kind: 'unavailable',
      code: 'http_error',
      status,
    });
    expect(asked).toHaveLength(1);
  },
);

test('MOD-133 the body of a refused read is cancelled, also when that fails', async () => {
  const cancel = vi.fn(() => Promise.reject(new Error('no cancel')));
  const { chargeRecordService } = setup(
    () => new Response(new ReadableStream({ cancel }), { status: 500 }),
  );

  const answer = await chargeRecordService.resolveCharge(CALL, NEVER);

  expect(answer).toStrictEqual({
    kind: 'unavailable',
    code: 'http_error',
    status: 500,
  });
  expect(cancel).toHaveBeenCalledTimes(1);
});

test('MOD-24 MOD-74 MOD-133 a read that rejects is a read_failed, asked once', async () => {
  const { chargeRecordService, asked } = setup(() =>
    Promise.reject(new Error('network down')),
  );

  const answer = await chargeRecordService.resolveCharge(CALL, NEVER);

  expect(answer).toStrictEqual({ kind: 'unavailable', code: 'read_failed' });
  expect(asked).toHaveLength(1);
});

test('MOD-74 MOD-133 a body that breaks off is a read_failed', async () => {
  const body = new ReadableStream({
    pull: () => Promise.reject(new TypeError('terminated')),
  });
  const { chargeRecordService } = setup(() => new Response(body));

  const answer = await chargeRecordService.resolveCharge(CALL, NEVER);

  expect(answer).toStrictEqual({ kind: 'unavailable', code: 'read_failed' });
});

test.each([
  { record: 'that is no UTF-8', body: Uint8Array.of(0xff) },
  { record: 'without a body', body: null },
])('MOD-74 MOD-133 a record $record is malformed', async ({ body }) => {
  const { chargeRecordService } = setup(() => new Response(body));

  const answer = await chargeRecordService.resolveCharge(CALL, NEVER);

  expect(answer).toStrictEqual({ kind: 'unavailable', code: 'malformed' });
});

test("MOD-31 MOD-133 the caller's abort ends the read", async () => {
  const caller = new AbortController();
  const { chargeRecordService } = setup(untilAborted);

  const reading = chargeRecordService.resolveCharge(CALL, caller.signal);
  caller.abort();

  await expect(reading).resolves.toStrictEqual({
    kind: 'unavailable',
    code: 'read_failed',
  });
});

test('MOD-31 MOD-133 the request bound of 5 s ends the read', async () => {
  const bound = new AbortController();
  const timeout = vi
    .spyOn(AbortSignal, 'timeout')
    .mockReturnValue(bound.signal);
  const { chargeRecordService } = setup(untilAborted);

  const reading = chargeRecordService.resolveCharge(CALL, NEVER);
  bound.abort();

  await expect(reading).resolves.toStrictEqual({
    kind: 'unavailable',
    code: 'read_failed',
  });
  expect(timeout.mock.calls).toStrictEqual([[5000]]);
});

test('MOD-81 a record of 64 KiB is taken', async () => {
  const padded = await makePaddedRecord(65_536);
  const { chargeRecordService } = setup(() => padded);

  const answer = await chargeRecordService.resolveCharge(CALL, NEVER);

  expect(answer).toStrictEqual({ kind: 'cost', costUsd: '0.000123' });
});

test('MOD-81 a record a byte over 64 KiB is too large', async () => {
  const padded = await makePaddedRecord(65_537);
  const { chargeRecordService } = setup(() => padded);

  const answer = await chargeRecordService.resolveCharge(CALL, NEVER);

  expect(answer).toStrictEqual({ kind: 'unavailable', code: 'too_large' });
});
