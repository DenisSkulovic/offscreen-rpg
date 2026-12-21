import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as api from '@offscreen/content-packages';

// Post-build check of the public surface through the package's own export map.

test('CPK-1 the root exposes exactly the release reader and its error', () => {
  assert.deepEqual(Object.keys(api).sort(), [
    'StarterReleaseError',
    'readStarterRelease',
  ]);
});
