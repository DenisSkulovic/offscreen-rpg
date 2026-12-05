import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  canEdit,
  canManage,
  canReadHistory,
  decideSelection,
  type ProfileAccess,
} from '../../src/sharing.js';

const custom = (patch: Partial<ProfileAccess>): ProfileAccess => ({
  kind: 'custom',
  isPublic: false,
  isArchived: false,
  role: null,
  ...patch,
});

test('selection: owner or built-in only; editor, reader and public reader copy first', () => {
  assert.equal(decideSelection(custom({ role: 'OWNER' })), 'selectable');
  assert.equal(
    decideSelection({ ...custom({}), kind: 'builtin' }),
    'selectable',
  );
  assert.equal(decideSelection(custom({ role: 'EDITOR' })), 'copy-first');
  assert.equal(decideSelection(custom({ role: 'READER' })), 'copy-first');
  assert.equal(decideSelection(custom({ isPublic: true })), 'copy-first');
});

test("another user's unshared profile is indistinguishable from a missing one", () => {
  assert.equal(decideSelection(custom({})), 'not-available');
  assert.equal(
    decideSelection(custom({ role: 'OWNER', isArchived: true })),
    'not-available',
  );
  assert.equal(
    decideSelection({ ...custom({}), kind: 'builtin', isArchived: true }),
    'not-available',
  );
});

test('edit and manage rules', () => {
  assert.ok(canEdit(custom({ role: 'EDITOR' })));
  assert.ok(!canEdit(custom({ role: 'READER' })));
  assert.ok(!canEdit(custom({ isPublic: true })));
  assert.ok(!canEdit({ ...custom({ role: 'OWNER' }), kind: 'builtin' }));
  assert.ok(!canEdit(custom({ role: 'OWNER', isArchived: true })));
  assert.ok(canManage(custom({ role: 'OWNER', isArchived: true })));
  assert.ok(!canManage(custom({ role: 'EDITOR' })));
  assert.ok(!canReadHistory(custom({ isPublic: true })));
  assert.ok(canReadHistory(custom({ role: 'READER' })));
});
