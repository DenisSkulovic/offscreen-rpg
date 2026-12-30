import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { test } from 'vitest';
import {
  checkModelAndPrice,
  checkRequestId,
  fitPrompt,
  isRequestId,
  prepareJob,
  checkImageSize,
} from './request.rules.js';

const request = { prompt: 'A lighthouse at dusk', width: 512, height: 512 };

test('PIX-28 a model is owner/alias with optional path segments, outside the workflows and comfy namespaces', () => {
  for (const model of ['fal-ai/flux', 'fal-ai/flux/schnell', 'a_b/c.d/e-1']) {
    assert.doesNotThrow(() => {
      checkModelAndPrice(model, 1);
    }, model);
  }
  for (const model of [
    'flux',
    'fal-ai/flux/../x',
    'fal-ai/./flux',
    'fal-ai/fl ux',
    'fal ai/flux',
    'fal-ai/flux?x',
    'fal-ai/flux/',
    'workflows/me/flow',
    'comfy/me/flow',
    undefined,
    ['fal-ai/flux'],
  ]) {
    assert.throws(() => {
      checkModelAndPrice(model, 1);
    }, TypeError);
  }
});

test('PIX-1 a unit price is a positive safe integer', () => {
  assert.doesNotThrow(() => {
    checkModelAndPrice('a/b', Number.MAX_SAFE_INTEGER);
  });
  for (const price of [
    0,
    -1,
    1.5,
    Number.MAX_SAFE_INTEGER + 1,
    '3000',
    3000n,
  ]) {
    assert.throws(() => {
      checkModelAndPrice('a/b', price);
    }, TypeError);
  }
});

test('PIX-12 a request id is 1 to 128 letters, digits and hyphens', () => {
  for (const id of ['a', 'A-1', 'x'.repeat(128)]) {
    assert.equal(isRequestId(id), true);
    assert.doesNotThrow(() => {
      checkRequestId(id);
    });
  }
  for (const id of ['', 'a/b', 'a?b', 'a_b', 'x'.repeat(129), '../status']) {
    assert.equal(isRequestId(id), false, id);
    assert.throws(() => {
      checkRequestId(id);
    }, TypeError);
  }
  assert.equal(isRequestId(7), false);
});

test('PIX-3 PIX-29 PIX-30 PIX-31 PIX-33 PIX-60 the prepared request asks for exactly one bounded image, the same bytes every time', () => {
  const job = prepareJob(request, 3000);
  assert.equal(
    job.body,
    '{"prompt":"A lighthouse at dusk","image_size":{"width":512,"height":512},"num_inference_steps":4,"num_images":1,"enable_safety_checker":true,"output_format":"jpeg","sync_mode":false}',
  );
  assert.equal(
    job.sha256,
    createHash('sha256').update(job.body, 'utf8').digest('hex'),
  );
  assert.equal(job.width, 512);
  assert.equal(job.height, 512);
  assert.equal(prepareJob({ ...request }, 3000).body, job.body);
});

test('PIX-4 the quote rounds the area up to whole megapixels at the unit price', () => {
  const quote = (width: number, height: number) =>
    prepareJob({ ...request, width, height }, 3000).quoteMicrousd;
  assert.equal(quote(512, 512), 3000n);
  assert.equal(quote(1008, 992), 3000n);
  assert.equal(quote(1024, 992), 6000n);
  assert.equal(quote(1024, 1024), 6000n);
});

test('PIX-5 PIX-20 PIX-34 PIX-58 an out-of-bounds request throws RangeError', () => {
  for (const bad of [
    { prompt: '' },
    { prompt: 'x'.repeat(2001) },
    { prompt: 'é'.repeat(1001) },
    { prompt: 'bell\u0007' },
    { prompt: 'tab\there' },
    { prompt: 'nul\u0000' },
    { prompt: 'unit\u001f' },
    { prompt: 'del\u007f' },
    { width: 240 },
    { width: 1040 },
    { width: 520 },
    { height: 240 },
    { height: 1040 },
    { height: 520 },
    { height: 512.5 },
  ]) {
    assert.throws(() => prepareJob({ ...request, ...bad }, 1), RangeError);
  }
  assert.throws(
    () =>
      Reflect.apply(prepareJob, undefined, [{ width: 512, height: 512 }, 1]),
    RangeError,
  );
  for (const good of [
    { prompt: 'x' },
    { prompt: 'two\nlines' },
    { prompt: ' \u0080' },
    { prompt: 'x'.repeat(2000) },
    { prompt: 'é'.repeat(1000) },
    { width: 256, height: 256 },
    { width: 1024, height: 1024 },
    { width: 272 },
  ]) {
    assert.doesNotThrow(() => prepareJob({ ...request, ...good }, 1));
  }
});

test('PIX-27 fitPrompt replaces control characters and cuts at the bound on a character boundary', () => {
  assert.equal(fitPrompt('a\u0000b\nc\u007fd'), 'a b\nc d');
  assert.equal(fitPrompt('plain text'), 'plain text');
  assert.equal(fitPrompt(''), '');
  assert.equal(fitPrompt('x'.repeat(2000)), 'x'.repeat(2000));
  assert.equal(fitPrompt('x'.repeat(5000)), 'x'.repeat(2000));
  // A three-byte character straddling the bound is dropped whole.
  assert.equal(fitPrompt(`${'x'.repeat(1999)}\u20ac`), 'x'.repeat(1999));
  const fitted = fitPrompt('\u20ac'.repeat(900));
  assert.equal(fitted, '\u20ac'.repeat(666));
  // The result is accepted by prepare.
  assert.doesNotThrow(() =>
    prepareJob({ prompt: fitted, width: 1024, height: 768 }, 1),
  );
});

test('PIX-58 the size check accepts what a generator makes and refuses anything else', () => {
  checkImageSize({ width: 256, height: 1024 });
  for (const bad of [240, 1040, 1000, 512.5]) {
    assert.throws(() => {
      checkImageSize({ width: bad, height: 512 });
    }, RangeError);
    assert.throws(() => {
      checkImageSize({ width: 512, height: bad });
    }, RangeError);
  }
});
