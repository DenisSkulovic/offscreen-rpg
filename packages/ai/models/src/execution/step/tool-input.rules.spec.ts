import { expect, test } from 'vitest';
import {
  findInputPieces,
  isCutOffInput,
  isSameInputs,
} from './tool-input.rules.js';

function frame(...calls: object[]): object {
  return { choices: [{ delta: { tool_calls: calls } }] };
}

test('MOD-175 the pieces of a frame are the input of each of its calls, with the id and place it names and whether it names a tool', () => {
  const pieces = findInputPieces(
    frame(
      { index: 1, id: 'c2', function: { name: 'read', arguments: '{' } },
      { function: { arguments: '}' } },
      { index: 0, id: null, function: null },
    ),
  );

  expect(pieces).toStrictEqual([
    { index: 1, id: 'c2', named: true, text: '{' },
    { index: undefined, id: undefined, named: false, text: '}' },
    { index: 0, id: undefined, named: false, text: '' },
  ]);
});

test.each([
  { value: undefined },
  { value: 'text' },
  { value: { error: { message: 'x' } } },
  { value: { choices: [] } },
  { value: { choices: [{ finish_reason: 'stop' }] } },
  { value: { choices: [{ delta: { content: 'x', tool_calls: null } }] } },
])('MOD-175 the frame $value holds no input', ({ value }) => {
  const pieces = findInputPieces(value);

  expect(pieces).toStrictEqual([]);
});

test.each([
  {
    state: 'the same in another order',
    sent: ['{"a":1}', '1', '2'],
    handed: ['2', '{"a":1}', '1'],
    same: true,
  },
  {
    state: 'the same but for blanks around',
    sent: ['{} \n'],
    handed: ['{}'],
    same: true,
  },
  { state: 'none', sent: [], handed: [], same: true },
  { state: 'one replaced', sent: ['{"id":'], handed: ['{}'], same: false },
  { state: 'one dropped', sent: ['{}'], handed: [], same: false },
  { state: 'one ended early', sent: ['12'], handed: ['1'], same: false },
])(
  'MOD-175 inputs that are $state are the same: $same',
  ({ sent, handed, same }) => {
    const read = isSameInputs(sent, handed);

    expect(read).toBe(same);
  },
);

test.each([{ text: '' }, { text: ' \n' }])(
  'MOD-172 the empty input "$text" is the same as {}',
  ({ text }) => {
    const read = isSameInputs([text], ['{}']);

    expect(read).toBe(true);
  },
);

test.each([
  { text: '{"id":', cutOff: true },
  { text: '{"id":"a"}', cutOff: false },
  { text: '', cutOff: false },
])('MOD-128 the input "$text" is cut off: $cutOff', ({ text, cutOff }) => {
  const read = isCutOffInput(text);

  expect(read).toBe(cutOff);
});
