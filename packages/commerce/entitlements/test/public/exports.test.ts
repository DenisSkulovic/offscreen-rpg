import assert from 'node:assert/strict';
import * as root from '@offscreen/entitlements';
import * as tables from '@offscreen/entitlements/db';
import { test } from 'vitest';

// The built package, as a consumer resolves it.

test('ENT-19 the root exposes exactly the catalog and the services', () => {
  assert.deepEqual(Object.keys(root).sort(), [
    'FEATURES',
    'createEntitlementServices',
  ]);
});

test('ENT-19 the services are the feature service', () => {
  assert.deepEqual(Object.keys(root.createEntitlementServices()), ['features']);
});

test('ENT-20 the db entry exposes exactly the two tables', () => {
  assert.deepEqual(Object.keys(tables).sort(), [
    'entitlementChange',
    'entitlementFeature',
  ]);
});
