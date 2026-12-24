import assert from 'node:assert/strict';
import { test } from 'vitest';
import { ReadMemoState } from './read-memo.state.js';

const MiB = 1_048_576;
// Two bytes a character: the bound counts bytes. One string, held under several ids.
const eight = 'é'.repeat(4 * MiB);

/** A memo holding exactly 64 MiB under the ids 0 to 7. */
function full() {
  const memo = new ReadMemoState();
  for (let id = 0; id < 8; id += 1) {
    memo.set(String(id), eight);
  }
  return memo;
}

test('TV-42 the memo holds 64 MiB and drops the oldest text beyond it', () => {
  const memo = full();
  assert.equal(memo.get('0'), eight);
  memo.set('one more byte', 'a');
  assert.equal(memo.get('0'), undefined);
  assert.equal(memo.get('1'), eight);
  assert.equal(memo.get('one more byte'), 'a');
  // What was dropped no longer counts.
  memo.set('small', 'a');
  assert.equal(memo.get('1'), eight);
});

test('TV-42 a text already held is not counted again', () => {
  const memo = full();
  memo.set('7', eight);
  assert.equal(memo.get('0'), eight);
});

test('TV-42 the only text is kept even when it alone is over the bound', () => {
  const memo = new ReadMemoState();
  const over = 'a'.repeat(64 * MiB + 1);
  memo.set('big', over);
  assert.equal(memo.get('big')?.length, over.length);
});
