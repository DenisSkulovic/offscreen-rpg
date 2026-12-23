import assert from 'node:assert/strict';
import { test } from 'node:test';

// Post-build check of the public surface through the package's own export map.

test('OBJ-1 OBJ-3 OBJ-33 the root exposes exactly the four runtime names', async () => {
  const api = await import('@offscreen/object-storage');
  assert.deepEqual(Object.keys(api).sort(), [
    'ObjectStorageError',
    'createObjectStorage',
    'maximumObjectBytes',
    'readObjectStorageConfig',
  ]);
});

test('OBJ-26 OBJ-33 ./testing exposes exactly MemoryObjectStorage', async () => {
  const api = await import('@offscreen/object-storage/testing');
  assert.deepEqual(Object.keys(api).sort(), ['MemoryObjectStorage']);
});
