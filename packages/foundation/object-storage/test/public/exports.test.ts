import * as root from '@offscreen/object-storage';
import * as testing from '@offscreen/object-storage/testing';
import { expect, test } from 'vitest';

// The built package, as a consumer resolves it.

test('OBJ-1 OBJ-3 OBJ-33 the root exposes exactly the four runtime names', () => {
  const names = Object.keys(root).sort();

  expect(names).toStrictEqual([
    'ObjectStorageError',
    'createObjectStorage',
    'maximumObjectBytes',
    'readObjectStorageConfig',
  ]);
});

test('OBJ-26 OBJ-44 ./testing exposes exactly MemoryObjectStorage', () => {
  const names = Object.keys(testing).sort();

  expect(names).toStrictEqual(['MemoryObjectStorage']);
});
