import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import test from 'node:test';
import { createImageGenerator, fitPrompt } from '../../dist/index.js';
import { falConfig, request, stubFetch } from './stub-fetch.mjs';

// Specification tests of configuration and the prepared request (PIX-1 to PIX-5, PIX-12).

const noNetwork = stubFetch([]);
const generator = () => createImageGenerator(falConfig(noNetwork.fetch));

test('PIX-1 an invalid configuration throws TypeError and sends nothing', () => {
  const base = falConfig(noNetwork.fetch);
  for (const bad of [
    { ...base, kind: 'other' },
    { ...base, credentials: '' },
    { ...base, model: 'flux' },
    { ...base, model: 'fal-ai/flux/../x' },
    { ...base, model: 'fal-ai/fl ux' },
    { ...base, model: 'workflows/me/flow' },
    { ...base, model: 'comfy/me/flow' },
    { ...base, unitPriceMicrousd: 0 },
    { ...base, unitPriceMicrousd: 1.5 },
    { ...base, unitPriceMicrousd: Number.MAX_SAFE_INTEGER + 1 },
  ]) {
    assert.throws(() => createImageGenerator(bad), TypeError);
  }
  assert.equal(noNetwork.calls.length, 0);
});

test('PIX-2 a generator reports its billing supplier and model', () => {
  const live = generator();
  assert.equal(live.supplier, 'fal');
  assert.equal(live.model, 'fal-ai/flux/schnell');
  const scripted = createImageGenerator({
    kind: 'scripted',
    model: 'fal-ai/flux/schnell',
    unitPriceMicrousd: 3000,
    script: {
      submit: 'accept',
      delayMs: 0,
      result: 'success',
      image: 'valid',
      costUsd: '0.003',
    },
  });
  assert.equal(scripted.supplier, 'scripted');
  assert.equal(scripted.model, 'fal-ai/flux/schnell');
});

test('PIX-3 the prepared request asks for exactly one bounded image, the same bytes every time', () => {
  const g = generator();
  const job = g.prepare(request);
  assert.deepEqual(JSON.parse(job.body), {
    prompt: 'A lighthouse at dusk',
    image_size: { width: 512, height: 512 },
    num_inference_steps: 4,
    num_images: 1,
    enable_safety_checker: true,
    output_format: 'jpeg',
    sync_mode: false,
  });
  assert.equal(
    job.sha256,
    createHash('sha256').update(job.body, 'utf8').digest('hex'),
  );
  assert.equal(job.width, 512);
  assert.equal(job.height, 512);
  assert.equal(g.prepare({ ...request }).body, job.body);
});

test('PIX-4 the quote rounds the area up to whole megapixels at the unit price', () => {
  const g = generator();
  assert.equal(g.prepare(request).quoteMicrousd, 3000n);
  assert.equal(
    g.prepare({ ...request, width: 1024, height: 1024 }).quoteMicrousd,
    6000n,
  );
  assert.equal(
    g.prepare({ ...request, width: 1008, height: 992 }).quoteMicrousd,
    3000n,
  );
});

test('PIX-5 PIX-20 an out-of-bounds request throws RangeError', () => {
  const g = generator();
  for (const bad of [
    { ...request, prompt: '' },
    { ...request, prompt: 'x'.repeat(2001) },
    { ...request, prompt: 'é'.repeat(1001) },
    { ...request, prompt: 'bell\u0007' },
    { ...request, prompt: 'tab\there' },
    { ...request, width: 240 },
    { ...request, width: 1040 },
    { ...request, height: 520 },
    { ...request, height: 512.5 },
  ]) {
    assert.throws(() => g.prepare(bad), RangeError);
  }
  assert.doesNotThrow(() => g.prepare({ ...request, prompt: 'two\nlines' }));
  assert.doesNotThrow(() =>
    g.prepare({ ...request, prompt: 'x'.repeat(2000) }),
  );
});

test('PIX-12 a malformed request id throws TypeError and sends nothing', async () => {
  const g = generator();
  for (const bad of ['', 'a/b', 'a?b', 'x'.repeat(129), '../status']) {
    await assert.rejects(() => g.status(bad), TypeError);
    await assert.rejects(() => g.result(bad), TypeError);
    await assert.rejects(() => g.cancel(bad), TypeError);
    await assert.rejects(() => g.dispose(bad), TypeError);
  }
  assert.equal(noNetwork.calls.length, 0);
});

test('PIX-27 fitPrompt replaces control characters and cuts at the bound on a character boundary', () => {
  assert.equal(fitPrompt('a\u0000b\nc\u007fd'), 'a b\nc d');
  assert.equal(fitPrompt('plain text'), 'plain text');
  assert.equal(fitPrompt(''), '');
  const long = fitPrompt('x'.repeat(5000));
  assert.equal(Buffer.byteLength(long, 'utf8'), 2000);
  // A three-byte character straddling the bound is dropped whole.
  const straddle = fitPrompt('x'.repeat(1999) + '\u20ac');
  assert.equal(straddle, 'x'.repeat(1999));
  const fitted = fitPrompt('\u20ac'.repeat(900));
  assert.equal(Buffer.byteLength(fitted, 'utf8'), 1998);
  // The result is accepted by prepare.
  assert.doesNotThrow(() =>
    generator().prepare({ prompt: fitted, width: 1024, height: 768 }),
  );
});
