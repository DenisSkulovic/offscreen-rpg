import assert from 'node:assert/strict';
import { test } from 'vitest';

import { accountSchema, changeSchema, lookupSchema } from './feature.schema.js';

const lookup = { userId: 'user-1', feature: 'live_writing' };
const change = {
  ...lookup,
  changeId: '00000000-0000-4000-8000-000000000001',
  held: true,
  expectedVersion: null,
  operator: 'operator-1',
  reason: 'closed access',
};

const accepts = (values: Record<string, unknown>) =>
  changeSchema.safeParse({ ...change, ...values }).success;

test('ENT-17 a user or operator is 1 to 256 bytes and a reason 1 to 1,000', () => {
  for (const [field, most] of [
    ['userId', 256],
    ['operator', 256],
    ['reason', 1000],
  ] as const) {
    assert.equal(accepts({ [field]: 'x' }), true, field);
    assert.equal(accepts({ [field]: 'é'.repeat(most / 2) }), true, field);
    assert.equal(accepts({ [field]: '' }), false, field);
    assert.equal(accepts({ [field]: 'x'.repeat(most + 1) }), false, field);
  }
});

test('ENT-17 ENT-6 a change identity is a UUID, held a boolean and the version null or a whole number from 1', () => {
  assert.equal(accepts({}), true);
  assert.equal(accepts({ expectedVersion: 1 }), true);
  for (const values of [
    { changeId: 'change-1' },
    { held: 'true' },
    { expectedVersion: 0 },
    { expectedVersion: 1.5 },
    { expectedVersion: undefined },
  ]) {
    assert.equal(accepts(values), false, JSON.stringify(values));
  }
});

test('ENT-17 ENT-1 every call refuses an unknown field, a user out of bounds and a feature outside the catalog', () => {
  for (const [schema, input] of [
    [accountSchema, { userId: 'user-1' }],
    [lookupSchema, lookup],
    [changeSchema, change],
  ] as const) {
    assert.equal(schema.safeParse(input).success, true);
    assert.equal(schema.safeParse({ ...input, extra: 1 }).success, false);
    assert.equal(
      schema.safeParse({ ...input, userId: 'x'.repeat(257) }).success,
      false,
    );
  }
  for (const schema of [lookupSchema, changeSchema]) {
    const input = schema === lookupSchema ? lookup : change;
    assert.equal(
      schema.safeParse({ ...input, feature: 'daily_steps' }).success,
      false,
    );
  }
});
