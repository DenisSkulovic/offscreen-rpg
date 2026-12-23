import assert from 'node:assert/strict';
import { test } from 'node:test';

// Post-build check of the public surface through the package's own export map.

test('OBJ-33 the root exposes exactly the four runtime names', async () => {
  const api = await import('@offscreen/object-storage');
  assert.deepEqual(Object.keys(api).sort(), [
    'ObjectStorageError',
    'createObjectStorage',
    'maximumObjectBytes',
    'readObjectStorageConfig',
  ]);
});

test('OBJ-33 ./testing exposes exactly MemoryObjectStorage', async () => {
  const api = await import('@offscreen/object-storage/testing');
  assert.deepEqual(Object.keys(api).sort(), ['MemoryObjectStorage']);
});

test('OBJ-1 OBJ-3 the root exports the setting functions, the error and the ceiling', async () => {
  const root = await import('@offscreen/object-storage');
  assert.deepEqual(Object.keys(root).sort(), [
    'ObjectStorageError',
    'createObjectStorage',
    'maximumObjectBytes',
    'readObjectStorageConfig',
  ]);
});

test('OBJ-26 the test double is the only testing export', async () => {
  const testing = await import('@offscreen/object-storage/testing');
  assert.deepEqual(Object.keys(testing), ['MemoryObjectStorage']);
});
