import assert from 'node:assert/strict';
import * as api from '@offscreen/images';
import { test } from 'vitest';
import * as types from '../../dist/src/image-job/image-generator.types.js';

// Post-build check of the public surface through the package's own export map.

test('PIX-17 the package exposes exactly the declared runtime names', () => {
  assert.deepEqual(Object.keys(api).sort(), [
    'checkImageSize',
    'createImageGenerator',
    'fitPrompt',
  ]);
});

test('PIX-17 the declared types add no runtime value', () => {
  assert.deepEqual(Object.keys(types), []);
});
