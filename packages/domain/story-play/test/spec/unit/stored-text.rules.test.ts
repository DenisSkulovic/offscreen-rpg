// Specification: how a stored text reads to a reader (SP-164) and a text saved into a story erased
// meanwhile (SP-204).
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { StoryErased } from '../../../src/story/story-play.errors.js';
import {
  contentState,
  storedTextId,
} from '../../../src/story/stored-text.rules.js';

describe('a stored text to a reader', () => {
  it('SP-164: reads present with words, erased when erased, corrupt otherwise', () => {
    assert.equal(contentState({ state: 'present', text: '' }), 'present');
    assert.equal(contentState({ state: 'present' }), 'corrupt');
    assert.equal(contentState({ state: 'erased' }), 'erased');
    assert.equal(contentState({ state: 'missing' }), 'corrupt');
    assert.equal(contentState({ state: 'corrupt', text: 'x' }), 'corrupt');
    assert.equal(contentState(undefined), 'corrupt');
  });
});

describe('the id a saved text got', () => {
  it('SP-204: is refused when the story was erased meanwhile', () => {
    assert.throws(
      () => storedTextId('story', { erased: true, ids: [] }),
      StoryErased,
    );
  });

  it('SP-204: is the first id the store answered, and there is one', () => {
    assert.equal(storedTextId('story', { erased: false, ids: ['a'] }), 'a');
    assert.throws(
      () => storedTextId('story', { erased: false, ids: [] }),
      /the text store returned no id/,
    );
  });
});
