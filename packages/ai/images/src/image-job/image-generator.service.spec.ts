import assert from 'node:assert/strict';
import { test } from 'vitest';
import { ImageGeneratorService } from './image-generator.service.js';
import type { ImageProviderClient } from './image-generator.types.js';

const OFFER = {
  supplier: 'scripted',
  model: 'fal-ai/flux/schnell',
  unitPriceMicrousd: 3000,
} as const;
const request = { prompt: 'A lighthouse at dusk', width: 512, height: 512 };
const reads = ['status', 'result', 'cancel', 'dispose'] as const;

/** A provider client that records each call. */
function serviceOver() {
  const calls: unknown[][] = [];
  const record = <Outcome>(call: unknown[], outcome: Outcome) => {
    calls.push(call);
    return Promise.resolve(outcome);
  };
  const client: ImageProviderClient = {
    submit: (...args) =>
      record(['submit', ...args], { kind: 'accepted', requestId: 'r' }),
    status: (...args) => record(['status', ...args], { kind: 'queued' }),
    result: (...args) => record(['result', ...args], { kind: 'expired' }),
    cancel: (...args) => record(['cancel', ...args], { kind: 'finished' }),
    dispose: (...args) => record(['dispose', ...args], { kind: 'disposed' }),
    acquire: (...args) => record(['acquire', ...args], { kind: 'refused' }),
  };
  return { service: new ImageGeneratorService(client, OFFER), calls };
}

const answers = {
  status: 'queued',
  result: 'expired',
  cancel: 'finished',
  dispose: 'disposed',
};

test("PIX-2 PIX-4 the service reports its offer's supplier and model and quotes at its price", () => {
  const { service } = serviceOver();
  assert.equal(service.supplier, 'scripted');
  assert.equal(service.model, 'fal-ai/flux/schnell');
  assert.equal(service.prepare(request).quoteMicrousd, 3000n);
});

test('PIX-6 the permit is asked once, with the exact bytes, before the client is called', async () => {
  const { service, calls } = serviceOver();
  const job = service.prepare(request);
  const signal = new AbortController().signal;
  const seen: [string, number][] = [];
  const outcome = await service.submit(job, {
    permit: (body) => {
      seen.push([body, calls.length]);
      return true;
    },
    signal,
  });
  assert.deepEqual(outcome, { kind: 'accepted', requestId: 'r' });
  assert.deepEqual(seen, [[job.body, 0]]);
  assert.deepEqual(calls, [['submit', job, signal]]);
});

test('PIX-6 PIX-18 a send without the permit never reaches the client', async () => {
  const { service, calls } = serviceOver();
  const job = service.prepare(request);
  for (const answer of [false, 'yes', 1, undefined]) {
    const outcome: unknown = await Reflect.apply(
      service.submit.bind(service),
      undefined,
      [job, { permit: () => answer }],
    );
    assert.deepEqual(outcome, { kind: 'not_sent', reason: 'permit_refused' });
  }
  assert.equal(calls.length, 0);
});

test('PIX-6 an already aborted signal sends nothing and asks no permit', async () => {
  const { service, calls } = serviceOver();
  let asked = 0;
  assert.deepEqual(
    await service.submit(service.prepare(request), {
      permit: () => {
        asked += 1;
        return true;
      },
      signal: AbortSignal.abort(),
    }),
    { kind: 'not_sent', reason: 'aborted' },
  );
  assert.equal(asked, 0);
  assert.equal(calls.length, 0);
});

test('PIX-12 a malformed request id never reaches the client', async () => {
  const { service, calls } = serviceOver();
  for (const operation of reads) {
    for (const bad of ['', 'a/b', 'a?b', 'x'.repeat(129), '../status']) {
      await assert.rejects(() => service[operation](bad), TypeError);
    }
  }
  assert.equal(calls.length, 0);
});

test("PIX-9 PIX-10 PIX-14 PIX-25 PIX-26 each call reaches the client with its arguments and the caller's signal", async () => {
  const { service, calls } = serviceOver();
  const signal = new AbortController().signal;
  const image = { url: 'https://v3.fal.media/a.png' };
  const size = { width: 256, height: 512 };
  for (const operation of reads) {
    assert.deepEqual(await service[operation]('a-1', { signal }), {
      kind: answers[operation],
    });
    await service[operation]('a-2');
  }
  await service.acquire(image, size, { signal });
  await service.acquire(image, size);
  assert.deepEqual(calls, [
    ...reads.flatMap((operation) => [
      [operation, 'a-1', signal],
      [operation, 'a-2', undefined],
    ]),
    ['acquire', image, size, signal],
    ['acquire', image, size, undefined],
  ]);
});
