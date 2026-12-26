import * as root from '@offscreen/entitlements';
import * as tables from '@offscreen/entitlements/db';
import { expect, test } from 'vitest';

test('ENT-19 the package exports exactly the catalog and the function that creates its services', () => {
  expect(Object.keys(root).sort()).toStrictEqual([
    'FEATURES',
    'createEntitlementServices',
  ]);
});

test('ENT-1 ENT-34 the catalog holds live_writing alone, held by every account by default', () => {
  expect(root.FEATURES).toStrictEqual({
    live_writing: { kind: 'boolean', heldByDefault: true },
  });
});

test('ENT-31 the services are exactly the features', () => {
  expect(Object.keys(root.createEntitlementServices())).toStrictEqual([
    'features',
  ]);
});

test('ENT-20 ENT-37 the db entry exports exactly the two tables', () => {
  expect(Object.keys(tables).sort()).toStrictEqual([
    'entitlementChange',
    'entitlementFeature',
  ]);
});
