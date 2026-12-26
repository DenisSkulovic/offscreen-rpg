import assert from 'node:assert/strict';
import { test } from 'vitest';
import { scriptedDatabase } from '@offscreen/db/testing';
import { profileId, root } from '../../test/fixtures/scripted-profiles.js';
import { ProfileRepository } from './profile.repository.js';

const profiles = new ProfileRepository();

test('STL-35 the root is locked in the mode asked for', async () => {
  for (const mode of ['update', 'share'] as const) {
    const { db, queries } = scriptedDatabase([root()]);
    await db.transaction((tx) => profiles.lock(tx, profileId, mode));
    assert.ok(queries()[0]?.text.endsWith(`for ${mode}`), mode);
  }
});

test('STL-38 another owner is one of the same profile with the owner role and another id', async () => {
  for (const [rows, expected] of [
    [[], false],
    [[{ user_id: 'bob' }], true],
  ] as const) {
    const { db } = scriptedDatabase([
      {
        statement: '"storyteller_profile_member"."user_id" <> $3',
        values: [profileId, 'OWNER', 'alice'],
        answer: rows,
      },
    ]);
    assert.equal(
      await db.transaction((tx) =>
        profiles.hasOtherOwner(tx, profileId, 'alice'),
      ),
      expected,
    );
  }
});

test('STL-10 a custom root that already exists is reported, not replaced', async () => {
  for (const [rows, expected] of [
    [[], false],
    [[{ id: profileId }], true],
  ] as const) {
    const { db } = scriptedDatabase([
      {
        statement: 'on conflict do nothing returning',
        values: [profileId, 'custom'],
        answer: rows,
      },
    ]);
    assert.equal(
      await db.transaction((tx) => profiles.insertCustomRoot(tx, profileId)),
      expected,
    );
  }
});

test('STL-28 STL-43 the operator archive change is limited to a built-in root', async () => {
  const { db } = scriptedDatabase([
    {
      statement:
        '"storyteller_profile"."id" = $2 and "storyteller_profile"."kind" = $3',
      values: [true, profileId, 'builtin'],
    },
  ]);
  await db.transaction((tx) =>
    profiles.setBuiltinArchived(tx, profileId, true),
  );
});

// (not built)
test.todo(
  'STL-81 the erasure of a deleted account takes its memberships and the private profiles of which it was the only member, except a revision that a remaining story uses',
);

// (not built)
test.todo(
  'STL-82 a shared or public profile stays without an Owner when the account of its only one is deleted, and nobody inherits it',
);

// (not built)
test.todo(
  'STL-83 a text that has to go by law or for safety is erased from every revision that holds it, copies and stories included',
);
