import assert from 'node:assert/strict';
import test from 'node:test';

// Post-build check of the public surface through the package's own export map.

test('TP-24 the root exposes exactly the four runtime names', async () => {
  const api = await import('@offscreen/temporal-payloads');
  assert.deepEqual(Object.keys(api).sort(), [
    'KeyRing',
    'createDataConverter',
    'failureConverterPath',
    'readKeyRing',
  ]);
});
