import { expect, test } from 'vitest';
import {
  createCollectionSchema,
  lifecycleSchema,
  revokeGrantSchema,
  setGrantRoleSchema,
  titleSchema,
} from './collection.schema.js';

const uuid = '3f2a9c1e-5b7d-4e8a-9c3b-1d2e3f4a5b6c';
const ids = { collectionId: uuid, operationId: uuid };
const creation = { operationId: uuid, title: 'T' };

test.each([
  { name: 'of 200 characters', title: 'a'.repeat(200), accepted: true },
  { name: 'that is empty', title: '', accepted: false },
  { name: 'of 201 characters', title: 'a'.repeat(201), accepted: false },
  { name: 'with NUL', title: 'a\0b', accepted: false },
  { name: 'that is no text', title: 7, accepted: false },
])(
  'DC-2 whether a title $name is accepted is $accepted',
  ({ title, accepted }) => {
    expect(titleSchema.safeParse(title).success).toBe(accepted);
  },
);

test.each([
  { name: 'an operation id and a title', input: creation, accepted: true },
  {
    name: 'an operation id that is no UUID',
    input: { ...creation, operationId: 'x' },
    accepted: false,
  },
  {
    name: 'a field of its own',
    input: { ...creation, mode: 'managed' },
    accepted: false,
  },
])(
  'DC-1 DC-2 whether a creation with $name is accepted is $accepted',
  ({ input, accepted }) => {
    expect(createCollectionSchema.safeParse(input).success).toBe(accepted);
  },
);

test.each([
  { role: 'owner', accepted: true },
  { role: 'editor', accepted: true },
  { role: 'reader', accepted: true },
  { role: 'admin', accepted: false },
  { role: 'Owner', accepted: false },
  { role: 'public', accepted: false },
  { role: '', accepted: false },
])('DC-3 whether "$role" is a role is $accepted', ({ role, accepted }) => {
  const input = { ...ids, userId: 'bob', role };

  expect(setGrantRoleSchema.safeParse(input).success).toBe(accepted);
});

test.each([
  { length: 0, accepted: false },
  { length: 1, accepted: true },
  { length: 256, accepted: true },
  { length: 257, accepted: false },
])(
  'DC-3 DC-4 whether an account id of $length characters is accepted is $accepted',
  ({ length, accepted }) => {
    const input = { ...ids, userId: 'a'.repeat(length) };

    expect(revokeGrantSchema.safeParse(input).success).toBe(accepted);
    expect(
      setGrantRoleSchema.safeParse({ ...input, role: 'owner' }).success,
    ).toBe(accepted);
  },
);

test.each([
  { name: 'two UUIDs', input: ids, accepted: true },
  {
    name: 'a collection id that is no UUID',
    input: { ...ids, collectionId: 'nope' },
    accepted: false,
  },
  {
    name: 'an operation id that is no UUID',
    input: { ...ids, operationId: 'nope' },
    accepted: false,
  },
  {
    name: 'a further field',
    input: { ...ids, role: 'owner' },
    accepted: false,
  },
])(
  'DC-8 whether a lifecycle change with $name is accepted is $accepted',
  ({ input, accepted }) => {
    expect(lifecycleSchema.safeParse(input).success).toBe(accepted);
  },
);

test('DC-4 a revocation that names a role is refused', () => {
  const input = { ...ids, userId: 'b', role: 'owner' };

  expect(revokeGrantSchema.safeParse(input).success).toBe(false);
});
