import assert from 'node:assert/strict';
import { test } from 'node:test';
import { admitSponsoredFunding } from '../../src/index.js';

const sponsored = { fundingMode: 'sponsored' } as const;
const lifetime = { key: 'sponsored-lifetime', window: { kind: 'lifetime' } };

test('admitted: sponsored funding with exactly one unselected lifetime rule', () => {
  assert.deepEqual(
    admitSponsoredFunding({
      effective: sponsored,
      accountRules: [lifetime, { key: 'other', window: { kind: 'rolling' } }],
    }),
    { status: 'admitted' },
  );
});

test('denied: prepaid and on-demand funding never use the sponsored allowance', () => {
  for (const fundingMode of ['prepaid', 'on-demand'] as const) {
    assert.deepEqual(
      admitSponsoredFunding({
        effective: { fundingMode },
        accountRules: [lifetime],
      }),
      { status: 'denied', reason: 'funding_mode_not_sponsored' },
    );
  }
});

test('denied: a missing rule, including near misses by key, window or selector', () => {
  const missing = { status: 'denied', reason: 'sponsored_rule_missing' };
  for (const accountRules of [
    [],
    [{ key: 'sponsored-daily', window: { kind: 'lifetime' } }],
    [{ key: 'sponsored-lifetime', window: { kind: 'rolling' } }],
    [{ ...lifetime, selector: { capability: 'text.generate' } }],
  ]) {
    assert.deepEqual(
      admitSponsoredFunding({ effective: sponsored, accountRules }),
      missing,
    );
  }
});

test('denied: duplicated rules are ambiguous', () => {
  assert.deepEqual(
    admitSponsoredFunding({
      effective: sponsored,
      accountRules: [lifetime, { ...lifetime }],
    }),
    { status: 'denied', reason: 'sponsored_rule_ambiguous' },
  );
});
