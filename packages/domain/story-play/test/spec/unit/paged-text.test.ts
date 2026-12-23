// Specification: a long text is read in pages that never split a character (SP-232).
import assert from 'node:assert/strict';
import { it } from 'node:test';
import { cutPage } from '../../../src/tools/paged-text.rules.js';

it('SP-232: an offset inside a character starts at that character', () => {
  assert.deepEqual(cutPage('a\u{1F600}b', 2), { text: '\u{1F600}b' });
  const long = '\u{1F600}'.repeat(6000);
  const page = cutPage(long, 1);
  assert.equal(page.text, long.slice(0, 10_000));
  assert.equal(page.next, 10_000);
});

it('SP-232: a page that would end inside a character ends before it, and the pages join to the text', () => {
  const long = `a${'\u{1F600}'.repeat(6000)}`;
  const first = cutPage(long);
  assert.equal(first.next, 9_999);
  assert.equal(first.text + cutPage(long, first.next).text, long);
});

it('SP-232: a text that fits is given whole, and an offset past its end gives nothing', () => {
  assert.deepEqual(cutPage('short'), { text: 'short' });
  assert.deepEqual(cutPage('short', 50), { text: '' });
});

it('SP-232: a short text is one page with no next', () => {
  assert.deepEqual(cutPage('short'), { text: 'short' });
});
