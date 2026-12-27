import assert from 'node:assert/strict';
import { test } from 'vitest';
import * as root from '@offscreen/library';
import { reading } from '../fixtures/editions.js';

// Post-build check of the public surface through the package's own export map.

test('LIB-14 the root exposes exactly the factory and the two rules', () => {
  assert.deepEqual(Object.keys(root).sort(), [
    'allowRead',
    'chooseVersion',
    'createLibraryServices',
  ]);
});

test('LIB-14 the factory gives the service `reading`', () => {
  assert.deepEqual(Object.keys(root.createLibraryServices(reading)), [
    'reading',
  ]);
});
