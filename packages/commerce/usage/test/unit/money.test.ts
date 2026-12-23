import assert from 'node:assert/strict';
import { test } from 'node:test';
import { MoneyFormatError } from '../../src/money/money.errors.js';
import {
  MAX_BIGINT,
  canonicalDecimal,
  fitsBigint,
  microusdCeil,
  parseDecimal,
} from '../../src/money/money.rules.js';

const canonical = (text: string) => canonicalDecimal(parseDecimal(text));
const micro = (text: string) => microusdCeil(parseDecimal(text));

test('equivalent spellings normalize to one value and keep the original lexeme', () => {
  for (const text of [
    '1',
    '1.0',
    '1.000',
    '01',
    '0.1e1',
    '10e-1',
    '1E0',
    '100e-2',
  ]) {
    assert.equal(canonical(text), '1');
  }
  assert.equal(canonical('0.50'), '0.5');
  assert.equal(canonical('5e-1'), '0.5');
  assert.equal(canonical('1.2500'), '1.25');
  assert.equal(canonical('12e2'), '1200');
  assert.equal(parseDecimal('1.000').lexeme, '1.000');
  for (const text of ['0', '0.000', '0e5', '0.0e-3', '000']) {
    assert.equal(canonical(text), '0');
    assert.equal(micro(text), 0n);
  }
});

test('USG-41 micro-USD rounds up exactly once, including submicro and exponent forms', () => {
  assert.equal(micro('1'), 1_000_000n);
  assert.equal(micro('0.000001'), 1n);
  assert.equal(micro('0.0000010'), 1n);
  assert.equal(micro('0.0000011'), 2n);
  assert.equal(micro('0.0000001'), 1n);
  assert.equal(micro('1e-6'), 1n);
  assert.equal(micro('1e-18'), 1n);
  assert.equal(micro('1.5e-6'), 2n);
  assert.equal(micro('2e3'), 2_000_000_000n);
  // Per-attempt ceil, never ceil of a sum: two 0.0000001 charges are 2, not 1.
  assert.equal(micro('0.0000001') + micro('0.0000001'), 2n);
});

test('USG-41 amounts beyond the bigint reservation domain are exact, not clipped', () => {
  const edge = micro('9223372036854.775807');
  assert.equal(edge, MAX_BIGINT);
  assert.equal(fitsBigint(edge), true);
  const over = micro('9223372036854.775808');
  assert.equal(over, MAX_BIGINT + 1n);
  assert.equal(fitsBigint(over), false);
  assert.equal(micro('1e18'), 10n ** 24n);
  assert.equal(fitsBigint(micro('1e18')), false);
});

test('syntactically invalid or unsafe amounts are rejected without echoing input', () => {
  const invalid = [
    '',
    ' 1',
    '1 ',
    '-1',
    '+1',
    '.5',
    '1.',
    '1e',
    '1e+',
    '1_0',
    '0x10',
    'NaN',
    'Infinity',
    '1,5',
    '1e19',
    '1e-19',
    '1' + '0'.repeat(32),
    '0.' + '0'.repeat(32),
    '1e' + '0'.repeat(63),
  ];
  for (const text of invalid) {
    assert.throws(
      () => parseDecimal(text),
      MoneyFormatError,
      JSON.stringify(text),
    );
  }
  assert.throws(
    () => parseDecimal('secret-9'),
    (error: Error) => !error.message.includes('secret'),
  );
});

test('documented limits are accepted exactly at the boundary', () => {
  assert.equal(canonical('9'.repeat(32)), '9'.repeat(32));
  assert.equal(canonical('1e18'), '1' + '0'.repeat(18));
  assert.equal(canonical('1e-18'), '0.' + '0'.repeat(17) + '1');
  assert.equal(canonical('1E+18'), '1' + '0'.repeat(18));
  const longest = '1e' + '0'.repeat(62);
  assert.equal(longest.length, 64);
  assert.equal(canonical(longest), '1');
});
