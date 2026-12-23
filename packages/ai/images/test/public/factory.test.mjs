import assert from 'node:assert/strict';
import test from 'node:test';
import { createImageGenerator } from '@offscreen/images';

// The factory is wiring, so it has no spec beside it: what it connects is proven through the built
// package (PIX-1, PIX-2), with the network replaced.

const MODEL = 'fal-ai/flux/schnell';
const ID = '764cabcf-b745-4b3e-ae38-1200304cf45b';
const script = {
  submit: 'accept',
  delayMs: 0,
  result: 'success',
  image: 'valid',
  costUsd: '0.003',
};
const live = {
  kind: 'fal',
  credentials: 'key-id:key-secret',
  model: MODEL,
  unitPriceMicrousd: 3000,
};
const scripted = {
  kind: 'scripted',
  model: MODEL,
  unitPriceMicrousd: 3000,
  script,
};
const request = { prompt: 'p', width: 512, height: 512 };

test('PIX-1 an invalid configuration throws TypeError and sends nothing', (context) => {
  const fetch = context.mock.method(globalThis, 'fetch', () => {
    throw new Error('no network');
  });
  for (const bad of [
    { ...live, kind: 'other' },
    { ...live, credentials: '' },
    { ...live, model: 'flux' },
    { ...live, unitPriceMicrousd: 0 },
    { ...scripted, model: 'flux' },
    { ...scripted, unitPriceMicrousd: 1.5 },
  ]) {
    assert.throws(() => createImageGenerator(bad), TypeError);
  }
  assert.equal(fetch.mock.callCount(), 0);
});

test('PIX-1 PIX-2 PIX-4 a generator reports its billing supplier and model and quotes at its price', () => {
  for (const [config, supplier] of [
    [live, 'fal'],
    [scripted, 'scripted'],
  ]) {
    const generator = createImageGenerator(config);
    assert.equal(generator.supplier, supplier);
    assert.equal(generator.model, MODEL);
    assert.equal(generator.prepare(request).quoteMicrousd, 3000n);
  }
});

test('PIX-1 a live generator uses the configured transport and credential, or the global fetch', async (context) => {
  const seen = [];
  const answer = (name) => async (url, init) => {
    seen.push([name, url, init.headers.authorization]);
    return new Response('{}', { status: 404 });
  };
  context.mock.method(globalThis, 'fetch', answer('global'));
  await createImageGenerator({ ...live, fetch: answer('own') }).status(ID);
  await createImageGenerator(live).status(ID);
  const url = `https://queue.fal.run/fal-ai/flux/requests/${ID}/status`;
  assert.deepEqual(seen, [
    ['own', url, 'Key key-id:key-secret'],
    ['global', url, 'Key key-id:key-secret'],
  ]);
});

test('PIX-15 a scripted generator keeps time by the configured clock, or by Date.now', async (context) => {
  context.mock.method(Date, 'now', () => 7000);
  for (const [config, at] of [
    [{ ...scripted, clock: () => 5000 }, 5000],
    [scripted, 7000],
  ]) {
    const generator = createImageGenerator(config);
    const job = generator.prepare(request);
    const outcome = await generator.submit(job, { permit: () => true });
    assert.match(outcome.requestId, new RegExp(`^scripted-${at}-512x512-`));
  }
});
