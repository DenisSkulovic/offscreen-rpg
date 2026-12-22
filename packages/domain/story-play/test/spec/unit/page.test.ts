// Specification: a long text is read in pages that never split a character (SP-232).
import assert from 'node:assert/strict';
import { it } from 'node:test';
import { pageOf } from '../../../src/workspace/page.js';

it('SP-232: an offset inside a character starts at that character', () => {
  assert.deepEqual(pageOf('a\u{1F600}b', 2), { text: '\u{1F600}b' });
  const long = '\u{1F600}'.repeat(6000);
  const page = pageOf(long, 1);
  assert.equal(page.text, long.slice(0, 10_000));
  assert.equal(page.next, 10_000);
});
