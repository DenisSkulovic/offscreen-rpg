// Specification of the refusals before an operation (AGT-48).
import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  byteLength,
  issuesDetail,
  prevalidateRaw,
} from './input-check.rules.js';

const live = new AbortController().signal;
const outcome = (raw: unknown, max = 1024, signal = live) =>
  prevalidateRaw(raw, max, signal)?.outcome;
const unsafe = {
  kind: 'recoverable',
  code: 'invalid-input',
  detail: 'unsafe-key',
};
const nested = (depth: number): unknown =>
  depth === 0 ? 1 : [nested(depth - 1)];

test('AGT-48 an aborted signal cancels with no effect, whatever the input', () => {
  const aborted = new AbortController();
  aborted.abort();
  assert.deepEqual(prevalidateRaw({ text: 1n }, 1, aborted.signal), {
    outcome: { kind: 'cancelled', effect: 'none' },
    disposition: { kind: 'known-no-effect' },
  });
});

test('AGT-48 a prototype, constructor or symbol key is unsafe at any depth', () => {
  const inputs: unknown[] = [
    JSON.parse('{"__proto__":{}}'),
    { a: [{ prototype: 1 }] },
    { a: { constructor: 1 } },
    { [Symbol('s')]: 1 },
    nested(18),
  ];
  for (const input of inputs) {
    assert.deepEqual(outcome(input), unsafe);
  }
  assert.equal(outcome(nested(16)), undefined);
});

test('AGT-48 an input may be exactly the limit in UTF-8 bytes and not one more', () => {
  const input = { text: '€€' }; // {"text":"…"} is 11 bytes around 6
  assert.equal(byteLength(input), 17);
  assert.equal(outcome(input, 17), undefined);
  assert.deepEqual(prevalidateRaw(input, 16, live), {
    outcome: { kind: 'recoverable', code: 'input-too-large' },
    disposition: { kind: 'known-no-effect' },
  });
});

test('AGT-48 an input with no JSON form is refused', () => {
  assert.deepEqual(outcome({ text: 1n }), {
    kind: 'recoverable',
    code: 'invalid-input',
    detail: 'not-json',
  });
});

test('AGT-48 schema issues are named by path and code within 200 characters', () => {
  assert.equal(
    issuesDetail([
      { path: ['a', 0], code: 'too_big' },
      { path: [], code: 'custom' },
    ]),
    'a.0:too_big,(root):custom',
  );
  const long = [{ path: ['x'.repeat(300)], code: 'custom' }];
  assert.equal(issuesDetail(long).length, 200);
});
