import assert from 'node:assert/strict';
import { test } from 'node:test';
import { step, VOCABULARY } from '../../test/fixtures/agent-tracing.js';
import type { MetadataRecord } from './agent-tracing.types.js';
import { admittedAttributes } from './vocabulary.rules.js';

const admitted = (record: MetadataRecord) =>
  admittedAttributes(VOCABULARY, record) !== undefined;

test('OBS-26 an integer is a whole number from the declared minimum to the maximum', () => {
  for (const count of [0, 100]) {
    assert.equal(admitted(step({ 'demo.count': count })), true, String(count));
  }
  for (const count of [-1, 101, 1.5, '3']) {
    assert.equal(admitted(step({ 'demo.count': count })), false, String(count));
  }
});

test('OBS-26 OBS-30 an enum value is one of the declared strings', () => {
  for (const outcome of ['ok', 'failed']) {
    assert.equal(admitted(step({ 'demo.outcome': outcome })), true);
  }
  for (const outcome of ['', 'OK', 'ok ', 1]) {
    assert.equal(admitted(step({ 'demo.outcome': outcome })), false);
  }
});

test('OBS-26 OBS-30 a UUID is a lower-case UUID and nothing around it', () => {
  const uuid = '01890a5d-ac96-774b-bcce-b302099a8057';
  assert.equal(admitted(step({ 'session.id': uuid })), true);
  for (const value of [
    uuid.toUpperCase(),
    `x${uuid}`,
    `${uuid}x`,
    '01890a5d-ac96-074b-bcce-b302099a8057',
    '01890a5d-ac96-774b-7cce-b302099a8057',
    'not-a-uuid',
  ]) {
    assert.equal(admitted(step({ 'session.id': value })), false, value);
  }
});

test('OBS-26 OBS-30 a decimal string has at most 18 digits on each side and no sign, exponent or leading zero', () => {
  const digits = '1'.repeat(18);
  for (const value of ['0', '10', '0.5', digits, `0.${digits}`]) {
    assert.equal(admitted(step({ 'demo.cost': value })), true, value);
  }
  for (const value of [
    `${digits}1`,
    `0.${digits}1`,
    '01',
    '-1',
    '1e5',
    '1.',
    '.5',
    '1,5',
    ' 1',
    0.5,
  ]) {
    assert.equal(admitted(step({ 'demo.cost': value })), false, String(value));
  }
});

test('OBS-26 a name or attribute that the vocabulary only inherits is not declared', () => {
  assert.equal(admitted(step({}, { name: 'toString', attributes: {} })), false);
  assert.equal(admitted(step({ constructor: 'x' })), false);
});

test('OBS-26 an attribute is declared per span name', () => {
  const attributes = { 'demo.outcome': 'ok' };
  assert.equal(admitted(step({}, { attributes })), true);
  assert.equal(admitted(step({}, { name: 'demo.other', attributes })), false);
});

test('OBS-26 an absent attribute is left out, and the span kind comes from the declaration', () => {
  assert.deepEqual(
    admittedAttributes(
      VOCABULARY,
      step({}, { name: 'demo.other', attributes: { 'session.id': undefined } }),
    ),
    { 'openinference.span.kind': 'CHAIN' },
  );
});

test('OBS-26 a record with a time that is not finite, or that ends before it starts, is not admitted', () => {
  assert.equal(admitted(step({}, { startedAtMs: 5, endedAtMs: 5 })), true);
  for (const times of [
    { startedAtMs: 5, endedAtMs: 4 },
    { startedAtMs: Number.NaN },
    { startedAtMs: Number.NEGATIVE_INFINITY },
    { endedAtMs: Number.NaN },
    { endedAtMs: Number.POSITIVE_INFINITY },
  ]) {
    assert.equal(admitted(step({}, times)), false, JSON.stringify(times));
  }
});
