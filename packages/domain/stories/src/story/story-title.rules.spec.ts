import assert from 'node:assert/strict';
import { test } from 'vitest';
import { shownTitle } from './story-title.rules.js';

test('STY-6 STY-28 a blank title reads as Untitled story and any other as itself', () => {
  assert.equal(shownTitle(''), 'Untitled story');
  assert.equal(shownTitle(' \n\t '), 'Untitled story');
  assert.equal(shownTitle(' A '), ' A ');
});
