import assert from 'node:assert/strict';
import { test } from 'vitest';
import { inventoryIdentity } from './inventory-identity.rules.js';

test('CPK-10 an identity is the kind, key and version', () => {
  assert.equal(
    inventoryIdentity('template', { key: 'tide', version: 12 }),
    'template tide@12',
  );
  assert.equal(
    inventoryIdentity('experience', { key: 'tide', version: 12 }),
    'experience tide@12',
  );
});
