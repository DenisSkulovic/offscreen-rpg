import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { LockedRoot } from '../../operations/operation.types.js';
import { hasCurrentGrant, isAdoptableRoot } from './eligibility.rules.js';

const root = (overrides: Partial<LockedRoot> = {}): LockedRoot => ({
  id: 'a',
  mode: 'ordinary',
  retiredAt: null,
  managerScopeId: null,
  ...overrides,
});

test('DC-63 DC-64 only an active ordinary collection is adoptable', () => {
  assert.ok(isAdoptableRoot(root()));
  assert.ok(!isAdoptableRoot(undefined));
  assert.ok(!isAdoptableRoot(root({ mode: 'managed', managerScopeId: 's' })));
  assert.ok(!isAdoptableRoot(root({ retiredAt: '2020-01-01T00:00:00Z' })));
});

test('DC-63 a current member of any role may adopt; a non-member may not', () => {
  for (const role of ['owner', 'editor', 'reader'] as const) {
    assert.ok(hasCurrentGrant(role), role);
  }
  assert.ok(!hasCurrentGrant(undefined));
});
