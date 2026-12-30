// Specification: what a paragraph of a passage is, the same for the page and for the place of an offer.
import assert from 'node:assert/strict';
import { it } from 'vitest';
import { paragraphsOf } from './paragraphs.rules.js';

it('SP-418 the paragraphs of a passage are its parts between blank lines, a single line break staying inside', () => {
  assert.deepEqual(
    paragraphsOf('Fog.\nStill fog.\n\nThe lamp.\r\n \t\r\n\n\nThe door.\n\n'),
    ['Fog.\nStill fog.', 'The lamp.', 'The door.'],
  );
  assert.deepEqual(paragraphsOf('\n\nFog.'), ['Fog.']);
  assert.deepEqual(paragraphsOf(''), []);
});
