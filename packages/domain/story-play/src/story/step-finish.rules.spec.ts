import assert from 'node:assert/strict';
import { it } from 'vitest';
import { finishOf } from './step-finish.rules.js';

it('SP-363 a step is finished by its published passage or its published setup, and else not', () => {
  assert.deepEqual(finishOf({ publishedPassage: 3 }, null), { passage: 3 });
  assert.deepEqual(finishOf({ publishedPassage: null }, 2), { setup: 2 });
  assert.equal(finishOf({ publishedPassage: null }, null), undefined);
});
