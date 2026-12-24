import assert from 'node:assert/strict';
import { test } from 'vitest';

// Post-build check of the public surface through the package's own export map.

test('PIX-17 the package exposes exactly the declared runtime names', async () => {
  const api = await import('@offscreen/images');
  assert.deepEqual(Object.keys(api).sort(), [
    'createImageGenerator',
    'fitPrompt',
  ]);
});

test('PIX-17 the declared types add no runtime value', async () => {
  const types = await import('../../dist/image-job/image-generator.types.js');
  assert.deepEqual(Object.keys(types), []);
});
