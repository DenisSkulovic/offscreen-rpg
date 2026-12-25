import { expect, test } from 'vitest';
import {
  createManagedSchema,
  exactBaseSchema,
  managerSchema,
} from './managed.schema.js';

const manager = { scopeId: 's', actorId: 'a' };
const creation = {
  operationId: '3f2a9c1e-5b7d-4e8a-9c3b-1d2e3f4a5b6c',
  title: 'T',
};

test.each([
  {
    name: 'ids of 256 characters',
    changes: { scopeId: 's'.repeat(256), actorId: 'a'.repeat(256) },
    accepted: true,
  },
  { name: 'an empty scope', changes: { scopeId: '' }, accepted: false },
  { name: 'an empty actor', changes: { actorId: '' }, accepted: false },
  {
    name: 'a scope of 257 characters',
    changes: { scopeId: 's'.repeat(257) },
    accepted: false,
  },
  {
    name: 'an actor of 257 characters',
    changes: { actorId: 'a'.repeat(257) },
    accepted: false,
  },
  { name: 'a role', changes: { role: 'owner' }, accepted: false },
])(
  'DC-32 whether a manager with $name is accepted is $accepted',
  ({ changes, accepted }) => {
    const input = { ...manager, ...changes };

    expect(managerSchema.safeParse(input).success).toBe(accepted);
  },
);

test.each([
  { name: 'an id and a title', changes: {}, accepted: true },
  {
    name: 'an operation id that is no UUID',
    changes: { operationId: 'x' },
    accepted: false,
  },
  {
    name: 'a title of 201 characters',
    changes: { title: 't'.repeat(201) },
    accepted: false,
  },
  { name: 'an unknown field', changes: { scopeId: 's' }, accepted: false },
])(
  'DC-32 whether a managed creation with $name is accepted is $accepted',
  ({ changes, accepted }) => {
    const input = { ...creation, ...changes };

    expect(createManagedSchema.safeParse(input).success).toBe(accepted);
  },
);

test.each([
  { name: '0', input: { baseEdition: 0, other: 1 }, accepted: true },
  { name: 'missing', input: {}, accepted: false },
  { name: '-1', input: { baseEdition: -1 }, accepted: false },
  { name: '1.5', input: { baseEdition: 1.5 }, accepted: false },
  { name: 'part of no object', input: null, accepted: false },
])(
  'DC-33 whether a base edition that is $name is exact is $accepted',
  ({ input, accepted }) => {
    expect(exactBaseSchema.safeParse(input).success).toBe(accepted);
  },
);
