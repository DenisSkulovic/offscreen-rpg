import assert from 'node:assert/strict';
import { test } from 'vitest';
import * as api from '@offscreen/content-packages';

// Post-build check of the public surface through the package's own export map.

test('CPK-1 the root exposes exactly the factory', () => {
  assert.deepEqual(Object.keys(api).sort(), ['createContentPackageServices']);
  assert.equal(
    typeof api.createContentPackageServices(() => []).starterReleases.read,
    'function',
  );
});
