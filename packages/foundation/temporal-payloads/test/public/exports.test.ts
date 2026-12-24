import assert from 'node:assert/strict';
import { test } from 'vitest';
import * as api from '@offscreen/temporal-payloads';

// Post-build check of the public surface through the package's own export map.

test('TP-24 the root exposes exactly the four runtime names', () => {
  assert.deepEqual(Object.keys(api).sort(), [
    'KeyRing',
    'createDataConverter',
    'failureConverterPath',
    'readKeyRing',
  ]);
});
