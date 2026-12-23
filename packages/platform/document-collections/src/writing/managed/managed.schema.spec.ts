import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  createManagedSchema,
  exactBaseSchema,
  managerSchema,
} from './managed.schema.js';

test('DC-32 a manager is a scope and an actor of 1 to 256 characters and nothing else', () => {
  const good = { scopeId: 's', actorId: 'a'.repeat(256) };
  assert.equal(managerSchema.safeParse(good).success, true);
  for (const bad of [
    { ...good, scopeId: '' },
    { ...good, actorId: '' },
    { ...good, scopeId: 's'.repeat(257) },
    { ...good, actorId: 'a'.repeat(257) },
    { ...good, role: 'owner' },
  ]) {
    assert.equal(managerSchema.safeParse(bad).success, false);
  }
});

test('DC-32 a managed creation names a UUID operation id and a bounded title', () => {
  const operationId = '3f2a9c1e-5b7d-4e8a-9c3b-1d2e3f4a5b6c';
  const good = { operationId, title: 'T' };
  assert.equal(createManagedSchema.safeParse(good).success, true);
  for (const bad of [
    { ...good, operationId: 'x' },
    { ...good, title: 't'.repeat(201) },
    { ...good, scopeId: 's' },
  ]) {
    assert.equal(createManagedSchema.safeParse(bad).success, false);
  }
});

test('DC-33 the exact base is a whole edition number from 0', () => {
  assert.equal(
    exactBaseSchema.safeParse({ baseEdition: 0, other: 1 }).success,
    true,
  );
  for (const bad of [{}, { baseEdition: -1 }, { baseEdition: 1.5 }, null]) {
    assert.equal(exactBaseSchema.safeParse(bad).success, false);
  }
});
