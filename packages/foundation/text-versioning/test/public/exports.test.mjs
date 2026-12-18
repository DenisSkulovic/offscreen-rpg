import assert from 'node:assert/strict';
import { test } from 'node:test';

// Post-build check of the public surface through the package's own export map.

test('TV-25 the root exposes exactly the eleven runtime names', async () => {
  const api = await import('@offscreen/text-versioning');
  assert.deepEqual(Object.keys(api).sort(), [
    'CHAIN_POLICY',
    'CodecBusyError',
    'CorruptContentError',
    'MAX_TEXT_BYTES',
    'acceptDelta',
    'decodeChain',
    'decodeFrom',
    'deltaAllowed',
    'digestOf',
    'encodeDelta',
    'encodeFull',
  ]);
});
