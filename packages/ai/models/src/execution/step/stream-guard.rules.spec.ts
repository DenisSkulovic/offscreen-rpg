import { expect, test } from 'vitest';
import { StreamGuardError } from './stream-guard.errors.js';
import {
  chargePart,
  isAllowedPart,
  measureValue,
} from './stream-guard.rules.js';

/** What the rules make of a part as given, also one that no adapter would produce. */
function chargeUntyped(part: object, textId?: string): unknown {
  return Reflect.apply(chargePart, undefined, [part, textId]);
}

test.each([
  { form: 'object', value: { a: 'é' }, bytes: 10 },
  { form: 'missing value', value: undefined, bytes: 0 },
  // {"name":"RangeError","message":"no"}
  { form: 'error', value: new RangeError('no'), bytes: 36 },
])(
  'MOD-29 an $form is measured as $bytes bytes of JSON',
  ({ value, bytes }) => {
    const size = measureValue(value);

    expect(size).toBe(bytes);
  },
);

test('MOD-169 a value that has no JSON cannot be measured', () => {
  expect(() => measureValue(1n)).toThrow(new StreamGuardError('unmeasurable'));
});

test.each([
  { type: 'stream-start' },
  { type: 'response-metadata' },
  { type: 'text-start' },
  { type: 'text-delta' },
  { type: 'text-end' },
  { type: 'reasoning-start' },
  { type: 'reasoning-delta' },
  { type: 'reasoning-end' },
  { type: 'tool-input-start' },
  { type: 'tool-input-delta' },
  { type: 'tool-input-end' },
  { type: 'tool-call' },
  { type: 'finish' },
  { type: 'ping' },
  { type: 'error' },
])('MOD-169 the kind $type is known', ({ type }) => {
  const allowed: unknown = Reflect.apply(isAllowedPart, undefined, [{ type }]);

  expect(allowed).toBe(true);
});

test.each([
  { type: 'reasoning-file' },
  { type: 'tool-result' },
  { type: 'tool-input-error' },
  { type: 'tool-approval-request' },
  { type: 'file' },
  { type: 'raw' },
  { type: 'source' },
  { type: 'custom' },
])('MOD-169 the kind $type is not known', ({ type }) => {
  const allowed: unknown = Reflect.apply(isAllowedPart, undefined, [{ type }]);

  expect(allowed).toBe(false);
});

test.each([{ textId: undefined }, { textId: '1' }])(
  'MOD-29 a text delta after the text $textId adds its UTF-16 units, and its other fields as metadata',
  ({ textId }) => {
    const delta = { type: 'text-delta', id: '1', delta: '\u{1F600}a' };

    const charge = chargeUntyped({ ...delta, providerMetadata: {} }, textId);

    expect(charge).toStrictEqual({
      textId: '1',
      textUnits: 3,
      measured: { type: 'text-delta', id: '1', providerMetadata: {} },
    });
  },
);

test.each([
  { part: { type: 'text-delta', id: '2', delta: 'x' } },
  { part: { type: 'text-delta', id: '1', delta: 7 } },
  { part: { type: 'text-start', id: '1' } },
  { part: { type: 'text-start', id: '2' } },
  { part: { type: 'text-end', id: '2' } },
])('MOD-169 after the text 1 the part $part is not admitted', ({ part }) => {
  const charge = chargeUntyped(part, '1');

  expect(charge).toBeUndefined();
});

test.each([
  { part: { type: 'text-start', id: '1' }, textId: undefined },
  { part: { type: 'text-end', id: '1' }, textId: undefined },
  { part: { type: 'finish' }, textId: '1' },
])(
  'MOD-29 the part $part adds all of itself as metadata',
  ({ part, textId }) => {
    const charge = chargeUntyped(part, textId);

    expect(charge).toStrictEqual({ textId: '1', textUnits: 0, measured: part });
  },
);
