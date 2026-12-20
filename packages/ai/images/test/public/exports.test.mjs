import assert from 'node:assert/strict';
import test from 'node:test';

// Post-build check of the public surface through the package's own export map.

test('PIX-17 the package exposes exactly the declared runtime names', async () => {
  const api = await import('@offscreen/images');
  assert.deepEqual(Object.keys(api).sort(), ['createImageGenerator']);
});
