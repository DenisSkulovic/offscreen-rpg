import assert from 'node:assert/strict';
import test from 'node:test';

import {
  MAX_RESPONSE_BODY_BYTES,
  boundResponseBody,
  boundResponseText,
  parseBoundedJson,
  parseNonnegativeCostLexeme,
} from '../../dist/providers/openrouter/decimal.js';

test('parseNonnegativeCostLexeme ceilings 0.0000001 to 1 microusd', () => {
  const result = parseNonnegativeCostLexeme('0.0000001');
  assert.equal(result.kind, 'valid');
  if (result.kind === 'valid') {
    assert.equal(result.chargedMicrousd, 1n);
    assert.equal(result.costLexeme, '0.0000001');
  }
});

test('parseNonnegativeCostLexeme rejects exponent above MAX_COST_EXPONENT', () => {
  const result = parseNonnegativeCostLexeme('1e19');
  assert.equal(result.kind, 'invalid');
});

test('parseNonnegativeCostLexeme rejects negative lexeme', () => {
  const result = parseNonnegativeCostLexeme('-0.01');
  assert.equal(result.kind, 'invalid');
});

test('parseBoundedJson refuses duplicate escaped-equivalent object keys', () => {
  assert.throws(
    () => parseBoundedJson('{"\\u0061":1,"a":2}'),
    (error) => error.name === 'DecimalParseError',
  );
});

test('boundResponseText refuses body over 65536 UTF-8 bytes', () => {
  const oversized = 'x'.repeat(MAX_RESPONSE_BODY_BYTES + 1);
  assert.throws(
    () => boundResponseText(oversized),
    (error) =>
      error.name === 'DecimalParseError' &&
      error.message === 'response-body-refused',
  );
});

test('boundResponseBody refuses raw bytes over 65536', () => {
  const bytes = new Uint8Array(MAX_RESPONSE_BODY_BYTES + 1);
  assert.throws(
    () => boundResponseBody(bytes),
    (error) =>
      error.name === 'DecimalParseError' &&
      error.message === 'response-body-refused',
  );
});

test('parseNonnegativeCostLexeme preserves representable overrun as unrepresentable', () => {
  const result = parseNonnegativeCostLexeme('9e18');
  assert.equal(result.kind, 'unrepresentable');
});

test('fatal UTF-8 in boundResponseBody is refused', () => {
  const invalid = new Uint8Array([0xff, 0xfe, 0xfd]);
  assert.throws(
    () => boundResponseBody(invalid),
    (error) =>
      error.name === 'DecimalParseError' &&
      error.message === 'response-body-refused',
  );
});
