import { expect, test } from 'vitest';

import {
  DIGEST,
  SESSION_ID,
  step,
  VOCABULARY,
} from '../../test/fixtures/agent-tracing.js';
import type { MetadataRecord } from './agent-tracing.types.js';
import { admittedAttributes } from './vocabulary.rules.js';

const DIGITS = '1'.repeat(18);

function isAdmitted(record: MetadataRecord): boolean {
  return admittedAttributes(VOCABULARY, record) !== undefined;
}

test.each([
  { count: 0, admitted: true },
  { count: 100, admitted: true },
  { count: -1, admitted: false },
  { count: 101, admitted: false },
  { count: 1.5, admitted: false },
  { count: '3', admitted: false },
])(
  'OBS-26 OBS-49 the integer $count is admitted: $admitted',
  ({ count, admitted }) => {
    const record = step({ 'demo.count': count });

    expect(isAdmitted(record)).toBe(admitted);
  },
);

test.each([
  { outcome: 'ok', admitted: true },
  { outcome: 'failed', admitted: true },
  { outcome: '', admitted: false },
  { outcome: 'OK', admitted: false },
  { outcome: 'ok ', admitted: false },
  { outcome: 1, admitted: false },
])(
  'OBS-26 OBS-49 the enum value "$outcome" is admitted: $admitted',
  ({ outcome, admitted }) => {
    const record = step({ 'demo.outcome': outcome });

    expect(isAdmitted(record)).toBe(admitted);
  },
);

test.each([
  { value: SESSION_ID, admitted: true },
  { value: SESSION_ID.toUpperCase(), admitted: false },
  { value: `x${SESSION_ID}`, admitted: false },
  { value: `${SESSION_ID}x`, admitted: false },
  { value: '01890a5d-ac96-074b-bcce-b302099a8057', admitted: false },
  { value: '01890a5d-ac96-774b-7cce-b302099a8057', admitted: false },
  { value: 'not-a-uuid', admitted: false },
])(
  'OBS-26 OBS-49 the UUID "$value" is admitted: $admitted',
  ({ value, admitted }) => {
    const record = step({ 'session.id': value });

    expect(isAdmitted(record)).toBe(admitted);
  },
);

test.each([
  { value: '0' },
  { value: '10' },
  { value: '0.5' },
  { value: DIGITS },
  { value: `0.${DIGITS}` },
])('OBS-26 OBS-49 the decimal "$value" is admitted', ({ value }) => {
  const record = step({ 'demo.cost': value });

  expect(isAdmitted(record)).toBe(true);
});

test.each([
  { value: `${DIGITS}1` },
  { value: `0.${DIGITS}1` },
  { value: '01' },
  { value: '-1' },
  { value: '1e5' },
  { value: '1.' },
  { value: '.5' },
  { value: '1,5' },
  { value: ' 1' },
  { value: 0.5 },
])('OBS-26 OBS-49 the decimal "$value" is not admitted', ({ value }) => {
  const record = step({ 'demo.cost': value });

  expect(isAdmitted(record)).toBe(false);
});

test.each([
  { fault: 'nothing wrong', value: DIGEST, admitted: true },
  { fault: 'one character less', value: DIGEST.slice(1), admitted: false },
  { fault: 'one character more', value: `${DIGEST}0`, admitted: false },
  { fault: 'upper case', value: DIGEST.toUpperCase(), admitted: false },
  { fault: 'a non-hex letter', value: `g${DIGEST.slice(1)}`, admitted: false },
  { fault: 'a word in it', value: `story${DIGEST.slice(5)}`, admitted: false },
  { fault: 'an algorithm prefix', value: `sha256:${DIGEST}`, admitted: false },
  { fault: 'a line after it', value: `${DIGEST}\nstory`, admitted: false },
  { fault: 'a number in its place', value: 1, admitted: false },
])(
  'OBS-26 OBS-49 a digest with $fault is admitted: $admitted',
  ({ value, admitted }) => {
    const record = step({ 'demo.digest': value });

    expect(isAdmitted(record)).toBe(admitted);
  },
);

test.each([
  {
    inherited: 'a span name',
    record: step({}, { name: 'toString', attributes: {} }),
  },
  { inherited: 'an attribute', record: step({ constructor: 'x' }) },
])(
  'OBS-26 $inherited that the vocabulary only inherits is not declared',
  ({ record }) => {
    expect(isAdmitted(record)).toBe(false);
  },
);

test.each([
  { name: 'demo.step', admitted: true },
  { name: 'demo.other', admitted: false },
])(
  'OBS-26 an attribute is declared per span name: under $name it is admitted: $admitted',
  ({ name, admitted }) => {
    const record = step({}, { name, attributes: { 'demo.outcome': 'ok' } });

    expect(isAdmitted(record)).toBe(admitted);
  },
);

test('OBS-26 an absent attribute is left out, and the span kind comes from the declaration', () => {
  const record = step(
    {},
    { name: 'demo.other', attributes: { 'session.id': undefined } },
  );

  const attributes = admittedAttributes(VOCABULARY, record);

  expect(attributes).toStrictEqual({ 'openinference.span.kind': 'CHAIN' });
});

test('OBS-26 a record that ends when it starts is admitted', () => {
  const record = step({}, { startedAtMs: 5, endedAtMs: 5 });

  expect(isAdmitted(record)).toBe(true);
});

test.each([
  { time: 'an end before the start', times: { startedAtMs: 5, endedAtMs: 4 } },
  { time: 'a start that is no number', times: { startedAtMs: Number.NaN } },
  {
    time: 'an infinite start',
    times: { startedAtMs: Number.NEGATIVE_INFINITY },
  },
  { time: 'an end that is no number', times: { endedAtMs: Number.NaN } },
  { time: 'an infinite end', times: { endedAtMs: Number.POSITIVE_INFINITY } },
])('OBS-26 a record with $time is not admitted', ({ times }) => {
  const record = step({}, times);

  expect(isAdmitted(record)).toBe(false);
});
