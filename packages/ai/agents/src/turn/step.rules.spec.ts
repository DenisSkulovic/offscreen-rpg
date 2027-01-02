// Specification of the decisions on one step's observation: whether a batch is admitted (AGT-9 to
// AGT-13), what an answer means (AGT-26 to AGT-30) and the code of an unsuccessful step
// (AGT-7, AGT-22, AGT-24), and the codes that Agents refuses with (AGT-202).
import assert from 'node:assert/strict';
import { test } from 'vitest';
import { call, read } from '../../test/fixtures/turn.js';
import {
  answerMeaning,
  batchRefusal,
  REFUSAL_CODES,
  rejected,
  unsuccessful,
  type BatchContext,
} from './step.rules.js';

const context = (over: Partial<BatchContext> = {}): BatchContext => ({
  maxCallsPerStep: 2,
  maxIdBytes: 128,
  maxInputBytes: 1024,
  exposure: ['read_doc'],
  attemptsLeft: 4,
  ...over,
});
const refusal = (calls: unknown, over: Partial<BatchContext> = {}) =>
  batchRefusal(calls, context(over));

test('AGT-10 an empty batch or a malformed call is an invalid proposal', () => {
  const bigint = { n: 0 };
  Reflect.set(bigint, 'n', 10n);
  const batches: unknown[] = [
    [],
    'not a list',
    undefined,
    [null],
    [read('')],
    [read('x'.repeat(129))],
    [{ toolName: 'read_doc', input: {} }],
    [{ toolCallId: 7, toolName: 'read_doc', input: {} }],
    [{ toolCallId: 'c1', toolName: 7, input: {} }],
    [call('c1', '')],
    [{ toolCallId: 'c1', toolName: 'read_doc' }],
    [read('c1'), call('c2', 'read_doc', { blob: 'x'.repeat(2000) })],
    [{ toolCallId: 'c1', toolName: 'read_doc', input: bigint }],
  ];
  for (const [index, batch] of batches.entries()) {
    assert.equal(refusal(batch), 'invalid-proposal', String(index));
  }
});

test('AGT-10 a call id and an input are bounded in UTF-8 bytes, at the last accepted byte', () => {
  const id = '😀'.repeat(32); // 128 bytes
  assert.equal(refusal([read(id)]), undefined);
  assert.equal(refusal([read(`${id}a`)]), 'invalid-proposal');
  // {"k":"…"} is 8 bytes around the text.
  const input = (text: string) => [call('c1', 'read_doc', { k: text })];
  const bound = { maxInputBytes: 20 };
  assert.equal(refusal(input('é'.repeat(6)), bound), undefined);
  assert.equal(refusal(input(`${'é'.repeat(6)}a`), bound), 'invalid-proposal');
});

test('AGT-11 a repeated call id refuses nothing', () => {
  assert.equal(refusal([read('c1'), read('c1')]), undefined);
});

test('AGT-9 only a tool offered in the step may be called, also by an inherited name', () => {
  for (const name of ['delete_all', 'constructor', 'toString', '__proto__']) {
    assert.equal(refusal([call('c1', name)]), 'tool-not-offered', name);
  }
});

test('AGT-180 a call where no tool was offered is an invalid proposal', () => {
  assert.equal(refusal([read('c1')], { exposure: [] }), 'invalid-proposal');
});

test('AGT-12 as many calls as the per-step limit are admitted and one more is too many', () => {
  assert.equal(refusal([read('a'), read('b')]), undefined);
  assert.equal(refusal([read('a'), read('b'), read('c')]), 'too-many-calls');
});

test('AGT-12 as many calls as there are attempts left are admitted and one more passes the limit', () => {
  const two = [read('a'), read('b')];
  assert.equal(refusal(two, { attemptsLeft: 2 }), undefined);
  assert.equal(refusal(two, { attemptsLeft: 1 }), 'tool-limit');
});

test('AGT-9 AGT-12 a batch with a wrong call is told of that first, not that it is too large', () => {
  assert.equal(
    refusal([read('a'), read('b'), call('c', 'other')]),
    'tool-not-offered',
  );
});

test('AGT-26 AGT-27 AGT-30 AGT-105 what an answer means under each terminal and phase', () => {
  const object = { a: 1 };
  const cases = [
    ['text', false, { text: 'a' }, 'text'],
    ['text', true, { text: 'a' }, 'text'],
    ['text', false, { text: '' }, 'invalid'],
    ['text', false, { text: '  \n' }, 'invalid'],
    ['text', false, {}, 'invalid'],
    ['text', false, { object }, 'invalid'],
    ['text', false, { text: 'a', object }, 'invalid'],
    ['object', false, { text: 'a' }, 'continue'],
    ['object', false, { object }, 'invalid'],
    ['object', false, {}, 'invalid'],
    ['object', true, { object }, 'object'],
    ['object', true, { text: 'a' }, 'invalid'],
    ['object', true, { text: 'a', object }, 'invalid'],
    ['object', true, {}, 'invalid'],
    [{ tool: 'submit' }, false, { text: 'a' }, 'continue'],
    [{ tool: 'submit' }, false, { object }, 'invalid'],
    [{ tool: 'submit' }, true, { text: 'a' }, 'invalid'],
    [{ tool: 'submit' }, true, { object }, 'invalid'],
  ] as const;
  for (const [terminal, final, observed, meaning] of cases) {
    assert.equal(
      answerMeaning(terminal, final, observed),
      meaning,
      JSON.stringify([terminal, final, observed]),
    );
  }
});

test('AGT-22 AGT-24 rejected messages end a turn by their reason', () => {
  assert.equal(rejected('limit'), 'context-limit');
  assert.equal(rejected('incompatible'), 'context-incompatible');
});

test('AGT-7 AGT-87 AGT-88 AGT-89 each unsuccessful step has its code', () => {
  const cases = [
    ['failed', 'x', 'generation-failed'],
    ['unknown', 'x', 'generation-unresolved'],
    ['refused', 'generation-limit', 'generation-limit'],
    ['refused', 'capacity-limit', 'capacity-limit'],
    ['refused', 'context-limit', 'context-limit'],
    ['refused', 'route-unavailable', 'generation-failed'],
    ['refused', 'cancelled', 'generation-failed'],
    ['cancelled', 'x', 'cancelled'],
  ] as const;
  for (const [kind, code, expected] of cases) {
    assert.equal(unsuccessful({ kind, code }), expected, `${kind} ${code}`);
  }
});

// By hand: a list built from the sentences would not see a code that has none.
test('AGT-202 the codes that Agents refuses with are these', () => {
  assert.deepEqual(REFUSAL_CODES.toSorted(), [
    'directory-not-empty',
    'directory-not-found',
    'file-exists',
    'file-not-found',
    'input-too-large',
    'invalid-input',
    'invalid-pattern',
    'is-directory',
    'not-applied',
    'not-directory',
    'read-only',
    'read-required',
    'several-submissions',
    'stale-file',
    'submission-not-run',
    'too-many-calls',
    'tool-limit',
    'tool-not-offered',
    'unknown-tool',
  ]);
});
