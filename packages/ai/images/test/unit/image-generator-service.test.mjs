import assert from 'node:assert/strict';
import test from 'node:test';
import { ImageGeneratorService } from '../../dist/image-job/image-generator.service.js';
import { createImageGenerator } from '../../dist/index.js';
import { falConfig, request, stubFetch } from './stub-fetch.mjs';

// The one service in front of a provider client: its checks come before any client call
// (PIX-6, PIX-12, PIX-18).

const OFFER = {
  supplier: 'scripted',
  model: 'fal-ai/flux/schnell',
  unitPriceMicrousd: 3000,
};

function serviceOver() {
  const calls = [];
  const client = Object.fromEntries(
    ['submit', 'status', 'result', 'cancel', 'dispose', 'acquire'].map(
      (operation) => [
        operation,
        (...args) => {
          calls.push([operation, ...args]);
          return Promise.resolve({ kind: operation });
        },
      ],
    ),
  );
  return { service: new ImageGeneratorService(client, OFFER), calls };
}

test('PIX-1 PIX-2 both kinds are the one service, naming their supplier and model', () => {
  const scripted = createImageGenerator({
    kind: 'scripted',
    model: OFFER.model,
    unitPriceMicrousd: 3000,
    script: {
      submit: 'accept',
      delayMs: 0,
      result: 'success',
      image: 'valid',
      costUsd: '0.01',
    },
  });
  const live = createImageGenerator(falConfig(stubFetch([]).fetch));
  for (const [generator, supplier] of [
    [scripted, 'scripted'],
    [live, 'fal'],
  ]) {
    assert.ok(generator instanceof ImageGeneratorService);
    assert.equal(generator.supplier, supplier);
    assert.equal(generator.model, OFFER.model);
  }
});

test('PIX-6 PIX-18 a send without the permit, or already aborted, never reaches the client', async () => {
  const { service, calls } = serviceOver();
  const job = service.prepare(request);
  assert.deepEqual(await service.submit(job, { permit: () => false }), {
    kind: 'not_sent',
    reason: 'permit_refused',
  });
  assert.deepEqual(await service.submit(job, { permit: () => 1 }), {
    kind: 'not_sent',
    reason: 'permit_refused',
  });
  assert.deepEqual(
    await service.submit(job, {
      permit: () => true,
      signal: AbortSignal.abort(),
    }),
    { kind: 'not_sent', reason: 'aborted' },
  );
  assert.equal(calls.length, 0);
  await service.submit(job, { permit: () => true });
  assert.deepEqual(calls, [['submit', job, undefined]]);
});

test('PIX-12 a malformed request id never reaches the client', async () => {
  const { service, calls } = serviceOver();
  for (const operation of ['status', 'result', 'cancel', 'dispose']) {
    await assert.rejects(() => service[operation]('a/b'), TypeError);
  }
  assert.equal(calls.length, 0);
});
