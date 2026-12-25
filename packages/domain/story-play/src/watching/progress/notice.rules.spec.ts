// Specification: which story a committed change's channel names (SP-180).
import assert from 'node:assert/strict';
import { it } from 'vitest';
import { readNoticeStory, toNoticeChannel } from './notice.rules.js';

it('SP-180 only a story hint channel, whole, names a story', () => {
  assert.equal(readNoticeStory('story:abc:hint'), 'abc');
  for (const channel of [
    undefined,
    'preview:abc',
    'story::hint',
    'story:a:b:hint',
    'x:story:abc:hint',
    'story:abc:hint:x',
  ]) {
    assert.equal(readNoticeStory(channel), undefined);
  }
});

it('SP-180 the channel a notice is published on names its story to the reader', () => {
  assert.equal(readNoticeStory(toNoticeChannel('story-1')), 'story-1');
});
