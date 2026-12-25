import { expect, test } from 'vitest';

import { ReadMemoState } from './read-memo.state.js';

const MiB = 1_048_576;
// Two bytes a character: the bound counts bytes. One string, held under several ids.
const EIGHT = 'é'.repeat(4 * MiB);

/** A memo holding exactly 64 MiB under the ids 0 to 7. */
function setup() {
  const readMemoState = new ReadMemoState();
  for (const id of ['0', '1', '2', '3', '4', '5', '6', '7']) {
    readMemoState.set(id, EIGHT);
  }
  return { readMemoState };
}

test('TV-76 the memo holds 64 MiB and drops the oldest text beyond it', () => {
  const { readMemoState } = setup();
  const full = readMemoState.find('0');

  readMemoState.set('one more byte', 'a');

  expect(full).toBe(EIGHT);
  expect(readMemoState.find('0')).toBeUndefined();
  expect(readMemoState.find('1')).toBe(EIGHT);
  expect(readMemoState.find('one more byte')).toBe('a');
});

test('TV-76 what the memo dropped no longer counts', () => {
  const { readMemoState } = setup();
  readMemoState.set('one more byte', 'a');

  readMemoState.set('small', 'a');

  expect(readMemoState.find('1')).toBe(EIGHT);
});

test('TV-76 a text already held is not counted again', () => {
  const { readMemoState } = setup();

  readMemoState.set('7', EIGHT);

  expect(readMemoState.find('0')).toBe(EIGHT);
});

test('TV-76 the only text is kept even when it alone is over the bound', () => {
  const readMemoState = new ReadMemoState();
  const over = 'a'.repeat(64 * MiB + 1);

  readMemoState.set('big', over);

  expect(readMemoState.find('big')).toHaveLength(over.length);
});
