import assert from 'node:assert/strict';
import { test } from 'node:test';
import { policyDigest } from '../../src/budgets.js';
import {
  accountPins,
  allowanceOf,
  tokenCountOf,
  tokenCoverage,
} from '../../src/composition/expense-read.js';

const known = (name: string, value: string) => ({
  state: 'known',
  name,
  value,
});

test('token count: zero is measured; duplicate, unavailable, malformed and oversized are unknown', () => {
  assert.equal(tokenCountOf([known('input_tokens', '0')], 'input_tokens'), 0);
  assert.equal(
    tokenCountOf([known('input_tokens', '2147483647')], 'input_tokens'),
    2147483647,
  );
  for (const measurements of [
    [],
    [{ state: 'unavailable', name: 'input_tokens' }],
    [known('input_tokens', '1'), known('input_tokens', '1')],
    [known('input_tokens', '01')],
    [known('input_tokens', '-1')],
    [known('input_tokens', '1.5')],
    [known('input_tokens', '2147483648')],
    [known('output_tokens', '5')],
  ]) {
    assert.equal(tokenCountOf(measurements, 'input_tokens'), null);
  }
});

test('coverage counts every attempt and sums only known counts', () => {
  assert.deepEqual(
    tokenCoverage([
      { final: true, count: 0 },
      { final: true, count: 7 },
      { final: true, count: null },
      { final: false, count: null },
    ]),
    { measured: 7, known: 2, unknown: 1, notFinal: 1 },
  );
});

const ACCOUNT = '11111111-1111-4111-8111-111111111111';
const rules = [
  { key: 'other', limitMicrousd: '5', window: { kind: 'lifetime' } },
  {
    key: 'sponsored-lifetime',
    limitMicrousd: '900',
    window: { kind: 'lifetime' },
  },
];
const digest = policyDigest('account', ACCOUNT, 3n, rules as never);
const pins = accountPins([
  { scopeKind: 'platform', scopeKey: 'platform', revision: '1', digest },
  { scopeKind: 'account', scopeKey: ACCOUNT, revision: '3', digest },
]);
const policy = { rules, digest, revision: '3' };

test('allowance is the pinned unfiltered sponsored-lifetime limit', () => {
  assert.deepEqual(allowanceOf(ACCOUNT, pins, policy), {
    status: 'limit',
    limitMicrousd: '900',
  });
});

test('allowance: no pin or no rule is not-recorded', () => {
  assert.deepEqual(allowanceOf(ACCOUNT, accountPins([]), undefined), {
    status: 'not-recorded',
  });
  const only = [rules[0]];
  const d = policyDigest('account', ACCOUNT, 3n, only as never);
  assert.deepEqual(
    allowanceOf(
      ACCOUNT,
      accountPins([
        { scopeKind: 'account', scopeKey: ACCOUNT, revision: '3', digest: d },
      ]),
      {
        rules: only,
        digest: d,
        revision: '3',
      },
    ),
    { status: 'not-recorded' },
  );
});

test('allowance: wrong-account or duplicate pin, or a lifetime rule with selector or other window, is corrupt', () => {
  const corrupt = { status: 'corrupt' };
  const pin = {
    scopeKind: 'account',
    scopeKey: ACCOUNT,
    revision: '3',
    digest,
  };
  assert.deepEqual(
    allowanceOf(
      ACCOUNT,
      accountPins([
        { ...pin, scopeKey: '22222222-2222-4222-8222-222222222222' },
      ]),
      policy,
    ),
    corrupt,
  );
  assert.deepEqual(
    allowanceOf(ACCOUNT, accountPins([pin, pin]), policy),
    corrupt,
  );
  for (const changed of [
    { selector: { capability: 'chat' } },
    { window: { kind: 'rolling', durationSeconds: 60 } },
  ]) {
    const odd = [{ ...rules[1], ...changed }];
    const d = policyDigest('account', ACCOUNT, 3n, odd as never);
    assert.deepEqual(
      allowanceOf(ACCOUNT, accountPins([{ ...pin, digest: d }]), {
        rules: odd,
        digest: d,
        revision: '3',
      }),
      corrupt,
    );
  }
});

test('allowance: malformed vector, missing row, wrong digest or older revision is corrupt', () => {
  const corrupt = { status: 'corrupt' };
  assert.deepEqual(allowanceOf(ACCOUNT, accountPins('x'), policy), corrupt);
  assert.deepEqual(allowanceOf(ACCOUNT, pins, undefined), corrupt);
  assert.deepEqual(
    allowanceOf(ACCOUNT, pins, { ...policy, digest: 'f'.repeat(64) }),
    corrupt,
  );
  assert.deepEqual(
    allowanceOf(ACCOUNT, pins, { ...policy, revision: '2' }),
    corrupt,
  );
  assert.deepEqual(
    allowanceOf(ACCOUNT, pins, { ...policy, rules: [{ nope: 1 }] }),
    corrupt,
  );
});
