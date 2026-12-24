import assert from 'node:assert/strict';
import * as root from '@offscreen/object-storage';
import * as testing from '@offscreen/object-storage/testing';
import { test } from 'vitest';

// The built package, as a consumer resolves it.

test('OBJ-1 OBJ-3 OBJ-33 the root exposes exactly the four runtime names', () => {
  assert.deepEqual(Object.keys(root).sort(), [
    'ObjectStorageError',
    'createObjectStorage',
    'maximumObjectBytes',
    'readObjectStorageConfig',
  ]);
});

test('OBJ-26 OBJ-33 ./testing exposes exactly MemoryObjectStorage', () => {
  assert.deepEqual(Object.keys(testing).sort(), ['MemoryObjectStorage']);
});
