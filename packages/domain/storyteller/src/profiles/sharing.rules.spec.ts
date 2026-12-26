import assert from 'node:assert/strict';
import { test } from 'vitest';
import {
  accessOf,
  canChangeVisibility,
  canCopy,
  canEdit,
  canManage,
  canReadCurrent,
  canReadHistory,
  decideSelection,
  type ProfileAccess,
} from './sharing.rules.js';

const custom = (patch: Partial<ProfileAccess>): ProfileAccess => ({
  kind: 'custom',
  isPublic: false,
  isArchived: false,
  role: null,
  ...patch,
});

test('STL-20 selection: owner or built-in only; editor, reader and public reader copy first', () => {
  assert.equal(decideSelection(custom({ role: 'OWNER' })), 'selectable');
  assert.equal(
    decideSelection({ ...custom({}), kind: 'builtin' }),
    'selectable',
  );
  assert.equal(decideSelection(custom({ role: 'EDITOR' })), 'copy-first');
  assert.equal(decideSelection(custom({ role: 'READER' })), 'copy-first');
  assert.equal(decideSelection(custom({ isPublic: true })), 'copy-first');
});

test("STL-40 another user's unshared profile is indistinguishable from a missing one", () => {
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

test('STL-11 STL-14 STL-41 edit and manage rules', () => {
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

test('STL-15 visibility: only an owner of an active custom profile', () => {
  assert.equal(canChangeVisibility(custom({ role: 'OWNER' })), true);
  assert.equal(canChangeVisibility(custom({ role: 'EDITOR' })), false);
  assert.equal(canChangeVisibility(custom({ role: 'READER' })), false);
  assert.equal(canChangeVisibility(custom({ isPublic: true })), false);
  assert.equal(
    canChangeVisibility(custom({ role: 'OWNER', isArchived: true })),
    false,
  );
  assert.equal(
    canChangeVisibility({ ...custom({ role: 'OWNER' }), kind: 'builtin' }),
    false,
  );
});

test('STL-13 STL-41 STL-66 reading the head: collaborators, and anyone when public or built-in; an archived profile only its owner', () => {
  assert.ok(canReadCurrent(custom({ role: 'READER' })));
  assert.ok(canReadCurrent(custom({ isPublic: true })));
  assert.ok(canReadCurrent({ ...custom({}), kind: 'builtin' }));
  assert.ok(!canReadCurrent(custom({})));
  assert.ok(canReadCurrent(custom({ role: 'OWNER', isArchived: true })));
  assert.ok(
    !canReadCurrent(
      custom({ role: 'EDITOR', isPublic: true, isArchived: true }),
    ),
  );
});

test('STL-16 STL-66 a copy needs a reader of an active profile', () => {
  assert.ok(canCopy(custom({ role: 'READER' })));
  assert.ok(canCopy(custom({ isPublic: true })));
  assert.ok(canCopy({ ...custom({}), kind: 'builtin' }));
  assert.ok(!canCopy(custom({})));
  assert.ok(!canCopy(custom({ role: 'OWNER', isArchived: true })));
});

test('STL-35 access is the root state with the actor role', () => {
  assert.deepEqual(
    accessOf(
      {
        id: 'p',
        kind: 'custom',
        builtinKey: null,
        isPublic: true,
        isArchived: true,
        createdAt: '',
      },
      'EDITOR',
    ),
    { kind: 'custom', isPublic: true, isArchived: true, role: 'EDITOR' },
  );
});
