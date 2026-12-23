import assert from 'node:assert/strict';
import { test } from 'node:test';
import { canRead } from './read-access.rules.js';

test('DC-5 DC-9 DC-46 every member reads an active collection; only an owner a retired one', () => {
  for (const role of ['owner', 'editor', 'reader']) {
    assert.equal(canRead({ retiredAt: null }, role), true, role);
    assert.equal(canRead({ retiredAt: 'then' }, role), role === 'owner', role);
  }
  assert.equal(canRead({ retiredAt: null }, undefined), false);
  assert.equal(canRead({ retiredAt: 'then' }, undefined), false);
});
