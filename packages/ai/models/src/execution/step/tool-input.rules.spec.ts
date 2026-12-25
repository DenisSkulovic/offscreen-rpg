import { expect, test } from 'vitest';
import { findInputPieces, isCutOffInput } from './tool-input.rules.js';

function frame(...calls: object[]): object {
  return { choices: [{ delta: { tool_calls: calls } }] };
}

test('MOD-101 the pieces of a frame are the input of each of its calls, with the id and place it names', () => {
  const pieces = findInputPieces(
    frame(
      { index: 1, id: 'c2', function: { name: 'read', arguments: '{' } },
      { function: { arguments: '}' } },
      { index: 0, id: null, function: null },
    ),
  );

  expect(pieces).toStrictEqual([
    { index: 1, id: 'c2', text: '{' },
    { index: undefined, id: undefined, text: '}' },
    { index: 0, id: undefined, text: '' },
  ]);
});

test.each([
  { value: undefined },
  { value: 'text' },
  { value: { error: { message: 'x' } } },
  { value: { choices: [] } },
  { value: { choices: [{ finish_reason: 'stop' }] } },
  { value: { choices: [{ delta: { content: 'x', tool_calls: null } }] } },
])('MOD-101 the frame $value holds no input', ({ value }) => {
  const pieces = findInputPieces(value);

  expect(pieces).toStrictEqual([]);
});

test.each([
  { text: '{"id":', cutOff: true },
  { text: '{', cutOff: true },
  { text: '{"id":"a"}', cutOff: false },
  { text: '{}', cutOff: false },
])('MOD-101 the input $text is cut off: $cutOff', ({ text, cutOff }) => {
  const read = isCutOffInput(text);

  expect(read).toBe(cutOff);
});

test.each([{ text: '' }, { text: ' \n' }])(
  'MOD-172 the empty input "$text" is not cut off',
  ({ text }) => {
    const read = isCutOffInput(text);

    expect(read).toBe(false);
  },
);
