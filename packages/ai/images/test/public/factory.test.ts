import assert from 'node:assert/strict';
import { test, vi } from 'vitest';
import {
  createImageGenerator,
  type ImageGeneratorConfig,
} from '@offscreen/images';

// The factory is wiring, so it has no spec beside it: what it connects is proven through the built
// package (PIX-1, PIX-2), with the network replaced.

type Live = Extract<ImageGeneratorConfig, { kind: 'fal' }>;
type Scripted = Extract<ImageGeneratorConfig, { kind: 'scripted' }>;

const MODEL = 'fal-ai/flux/schnell';
const ID = '764cabcf-b745-4b3e-ae38-1200304cf45b';
const script: Scripted['script'] = {
  submit: 'accept',
  delayMs: 0,
  result: 'success',
  image: 'valid',
  costUsd: '0.003',
};
const live: Live = {
  kind: 'fal',
  credentials: 'key-id:key-secret',
  model: MODEL,
  unitPriceMicrousd: 3000,
};
const scripted: Scripted = {
  kind: 'scripted',
  model: MODEL,
  unitPriceMicrousd: 3000,
  script,
};
const request = { prompt: 'p', width: 512, height: 512 };

test('PIX-1 PIX-28 an invalid configuration throws TypeError and sends nothing', () => {
  const fetch = vi.spyOn(globalThis, 'fetch').mockImplementation(() => {
    throw new Error('no network');
  });
  for (const bad of [
    Object.assign({ ...live }, { kind: 'other' }),
    { ...live, credentials: '' },
    { ...live, model: 'flux' },
    { ...live, unitPriceMicrousd: 0 },
    { ...scripted, model: 'flux' },
    { ...scripted, unitPriceMicrousd: 1.5 },
  ]) {
    assert.throws(() => createImageGenerator(bad), TypeError);
  }
  assert.equal(fetch.mock.calls.length, 0);
});

test('PIX-2 PIX-4 a generator reports its billing supplier and model and quotes at its price', () => {
  for (const [config, supplier] of [
    [live, 'fal'],
    [scripted, 'scripted'],
  ] as const) {
    const generator = createImageGenerator(config);
    assert.equal(generator.supplier, supplier);
    assert.equal(generator.model, MODEL);
    assert.equal(generator.prepare(request).quoteMicrousd, 3000n);
  }
});

test('PIX-37 a live generator uses the configured transport and credential, or the global fetch', async () => {
  const seen: unknown[] = [];
  const answer =
    (name: string): typeof fetch =>
    (url, init) => {
      seen.push([name, url, new Headers(init?.headers).get('authorization')]);
      return Promise.resolve(new Response('{}', { status: 404 }));
    };
  vi.spyOn(globalThis, 'fetch').mockImplementation(answer('global'));
  await createImageGenerator({ ...live, fetch: answer('own') }).status(ID);
  await createImageGenerator(live).status(ID);
  const url = `https://queue.fal.run/fal-ai/flux/requests/${ID}/status`;
  assert.deepEqual(seen, [
    ['own', url, 'Key key-id:key-secret'],
    ['global', url, 'Key key-id:key-secret'],
  ]);
});

test('PIX-32 preparing a job sends nothing, and submitting it sends that exact message', async () => {
  const bodies: unknown[] = [];
  const fetch: typeof globalThis.fetch = (_url, init) => {
    bodies.push(init?.body);
    return Promise.resolve(new Response('{}', { status: 500 }));
  };
  const generator = createImageGenerator({ ...live, fetch });
  const job = generator.prepare(request);
  assert.deepEqual(bodies, []);
  await generator.submit(job, { permit: () => true });
  assert.deepEqual(bodies, [job.body]);
});

test('PIX-54 a scripted generator keeps time by the configured clock, or by Date.now', async () => {
  vi.spyOn(Date, 'now').mockImplementation(() => 7000);
  for (const [config, at] of [
    [{ ...scripted, clock: () => 5000 }, 5000],
    [scripted, 7000],
  ] as const) {
    const generator = createImageGenerator(config);
    const job = generator.prepare(request);
    const outcome = await generator.submit(job, { permit: () => true });
    assert.ok(outcome.kind === 'accepted');
    assert.match(
      outcome.requestId,
      new RegExp(`^scripted-${String(at)}-512x512-`),
    );
  }
});
