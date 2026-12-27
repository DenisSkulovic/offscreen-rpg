// Specification: a long text is read in pages that never split a character, within an output limit
// that holds them (AGT-162, AGT-164).
import assert from 'node:assert/strict';
import { it } from 'vitest';
import { cutPage, maxPageBytes, pagingNote } from './paged-text.rules.js';

it('AGT-162 an offset inside a character starts at that character', () => {
  assert.deepEqual(cutPage('a\u{1F600}b', 10, 2), { text: '\u{1F600}b' });
  const long = '\u{1F600}'.repeat(6);
  assert.deepEqual(cutPage(long, 4, 1), { text: long.slice(0, 4), next: 4 });
});

it('AGT-162 a page that would end inside a character ends before it, and the pages join to the text', () => {
  const long = `a${'\u{1F600}'.repeat(3)}`;
  const first = cutPage(long, 4);
  assert.equal(first.next, 3);
  assert.equal(first.text + cutPage(long, 4, first.next).text, long);
});

it('AGT-162 a text that fits is given whole with no next, and an offset past its end gives nothing', () => {
  assert.deepEqual(cutPage('short', 5), { text: 'short' });
  assert.deepEqual(cutPage('short', 5, 50), { text: '' });
});

it('AGT-164 the output limit holds a page of the most escaped characters, and is at least 64 KiB', () => {
  for (const units of [2, 10_000, 100_000]) {
    const page = cutPage('\u0001'.repeat(units + 1), units);
    assert.ok(Buffer.byteLength(JSON.stringify(page)) <= maxPageBytes(units));
  }
  assert.equal(maxPageBytes(2), 64 * 1024);
  assert.equal(maxPageBytes(10_000), 64 * 1024);
});

it('AGT-163 tells the page size and how to read on', () => {
  assert.equal(
    pagingNote(500),
    'At most 500 characters per call; a longer text has next: pass it as offset for the rest.',
  );
});
