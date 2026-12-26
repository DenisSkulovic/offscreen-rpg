import assert from 'node:assert/strict';
import { test } from 'vitest';
import { parseArgs } from './command-line.rules.js';

test('PUB-9 an out-of-bounds operator or source ref, a bad key and an unknown argument or command are refused', () => {
  const publish = ['publish', 'dir', '--operator'];
  for (const [args, message] of [
    [['publish', 'dir'], /publish requires --operator/],
    [[...publish, 'o'.repeat(249)], /--operator must be at most 248/],
    [[...publish, 'ops', '--source-ref', ''], /--source-ref must be/],
    [[...publish, 'ops', '--source-ref', 'r'.repeat(257)], /--source-ref must/],
    [['archive', 'novelist'], /archive requires --operator/],
    [['restore', 'Novelist', '--operator', 'ops'], /invalid built-in key/],
    [
      ['archive', 'novelist', '--operator', 'ops', '--source-ref', 'x'],
      /unknown argument: --source-ref/,
    ],
    [['archive', 'novelist', '--operator', 'o'.repeat(249)], /at most 248/],
    [['retire', 'novelist', '--operator', 'ops'], /Usage:/],
    [['check'], /Usage:/],
  ] as const) {
    assert.throws(() => parseArgs([...args]), message);
  }
});

test('PUB-9 the largest operator and source ref are accepted', () => {
  assert.deepEqual(
    parseArgs([
      'publish',
      'dir',
      '--operator',
      'o'.repeat(248),
      '--source-ref',
      'r'.repeat(256),
    ]),
    {
      command: 'publish',
      target: 'dir',
      operator: 'o'.repeat(248),
      sourceRef: 'r'.repeat(256),
    },
  );
});

test.todo('PUB-15 a refused argument or folder is not repeated');
