import assert from 'node:assert/strict';
import { test } from 'vitest';
import { storyTitleSchema } from './stories.types.js';

const read = (title: string) => storyTitleSchema.safeParse(title);

test('STY-68 STY-79 a new title is kept without the white space around it, up to 200 code points', () => {
  assert.equal(read('  The keeper  ').data, 'The keeper');
  assert.equal(read('\u{1F600}'.repeat(200)).success, true);
  assert.equal(read('\u{1F600}'.repeat(201)).success, false);
});

test('STY-54 STY-79 a blank title, a line break, a control character and a broken character are refused', () => {
  for (const title of ['', ' \t ', 'a\nb', 'a\tb', 'a\0b', 'a\ud800']) {
    assert.equal(read(title).success, false, JSON.stringify(title));
  }
});

test('STY-79 a title that shows nothing is refused', () => {
  for (const title of ['\u200b', '\u200b \u2060', '\u3164']) {
    assert.equal(read(title).success, false, JSON.stringify(title));
  }
  assert.equal(read('\u{1F600}').success, true);
});
