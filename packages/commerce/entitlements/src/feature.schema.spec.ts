import { expect, test } from 'vitest';

import { makeChange } from '../test/fixtures/rows.js';
import { accountSchema, changeSchema, lookupSchema } from './feature.schema.js';

const LOOKUP = { userId: 'user-1', feature: 'live_writing' };

test.each([
  { field: 'userId', most: 256 },
  { field: 'operator', most: 256 },
  { field: 'reason', most: 1000 },
])('ENT-17 $field has 1 to $most UTF-8 bytes', ({ field, most }) => {
  const accepts = (bytes: number) =>
    changeSchema.safeParse({ ...makeChange(), [field]: 'x'.repeat(bytes) })
      .success;

  expect(accepts(0)).toBe(false);
  expect(accepts(1)).toBe(true);
  expect(accepts(most)).toBe(true);
  expect(accepts(most + 1)).toBe(false);
});

test.each([
  { what: 'an identity that is no UUID', part: { changeId: 'change-1' } },
  { what: 'a state that is no boolean', part: { held: 'true' } },
  { what: 'a version below 1', part: { expectedVersion: 0 } },
  { what: 'a version that is not whole', part: { expectedVersion: 1.5 } },
  { what: 'no named version', part: { expectedVersion: undefined } },
])('ENT-17 a change with $what is refused', ({ part }) => {
  const change = { ...makeChange(), ...part };

  expect(changeSchema.safeParse(change).success).toBe(false);
});

test.each([{ expectedVersion: null }, { expectedVersion: 1 }])(
  'ENT-6 a change may name the version $expectedVersion',
  ({ expectedVersion }) => {
    const change = makeChange({ expectedVersion });

    expect(changeSchema.safeParse(change).success).toBe(true);
  },
);

test.each([
  { call: 'read', schema: accountSchema, input: { userId: 'user-1' } },
  { call: 'check', schema: lookupSchema, input: LOOKUP },
  { call: 'change', schema: changeSchema, input: makeChange() },
])('ENT-17 a $call with an unknown field is refused', ({ schema, input }) => {
  const known = schema.safeParse(input).success;
  const unknown = schema.safeParse({ ...input, extra: 1 }).success;

  expect({ known, unknown }).toStrictEqual({ known: true, unknown: false });
});

test.each([
  { call: 'check', schema: lookupSchema, input: LOOKUP },
  { call: 'change', schema: changeSchema, input: makeChange() },
])(
  'ENT-22 a $call of a feature outside the catalog is refused',
  ({ schema, input }) => {
    const outside = { ...input, feature: 'other' };

    expect(schema.safeParse(outside).success).toBe(false);
  },
);
