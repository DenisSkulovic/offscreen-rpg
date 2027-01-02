import assert from 'node:assert/strict';
import { test } from 'vitest';
import * as api from '@offscreen/account-erasure';

// Post-build check of the public surface through the package's own export map.

test('AE-14 the root exposes exactly the factory', () => {
  assert.deepEqual(Object.keys(api), ['createAccountErasureServices']);
});
