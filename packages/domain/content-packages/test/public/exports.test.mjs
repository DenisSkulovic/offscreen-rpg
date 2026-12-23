import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as api from '@offscreen/content-packages';

// Post-build check of the public surface through the package's own export map.

test('CPK-1 the root exposes exactly the factory and the release error', () => {
  assert.deepEqual(Object.keys(api).sort(), [
    'StarterReleaseError',
    'createContentPackageServices',
  ]);
  assert.equal(
    typeof api.createContentPackageServices().starterReleases.read,
    'function',
  );
});
