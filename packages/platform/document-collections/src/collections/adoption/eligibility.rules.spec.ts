import { expect, test } from 'vitest';
import type { LockedRoot } from '../../operations/operation.types.js';
import { isAdoptableRoot } from './eligibility.rules.js';

function makeRoot(changes: Partial<LockedRoot> = {}): LockedRoot {
  return {
    id: 'a',
    mode: 'ordinary',
    retiredAt: null,
    managerScopeId: null,
    ...changes,
  };
}

test.each([
  { name: 'an active ordinary collection', root: makeRoot(), adoptable: true },
  { name: 'a missing collection', root: undefined, adoptable: false },
  {
    name: 'a managed collection',
    root: makeRoot({ mode: 'managed', managerScopeId: 's' }),
    adoptable: false,
  },
  {
    name: 'a retired collection',
    root: makeRoot({ retiredAt: '2020-01-01T00:00:00Z' }),
    adoptable: false,
  },
])(
  'DC-63 DC-64 DC-104 whether $name can be adopted is $adoptable',
  ({ root, adoptable }) => {
    expect(isAdoptableRoot(root)).toBe(adoptable);
  },
);
