import assert from 'node:assert/strict';
import { test } from 'vitest';
import { scriptedDatabase } from '@offscreen/db/testing';
import { id, profileId } from '../../test/fixtures/scripted-profiles.js';
import { ProfileErasureRepository } from './profile-erasure.repository.js';

const erasures = new ProfileErasureRepository();

test('STL-81 the roots of the account’s own custom profiles are locked for update, in id order', async () => {
  const { db, queries } = scriptedDatabase([
    { statement: 'from "storyteller_profile" where', values: ['custom', 'a'] },
  ]);
  await db.transaction((tx) => erasures.lockProfiles(tx, 'a'));
  assert.match(
    queries()[0]?.text ?? '',
    /order by "storyteller_profile"\."id" asc for update$/,
  );
});

test('STL-81 a profile has a member when one is stored', async () => {
  for (const [rows, expected] of [
    [[], false],
    [[{ user_id: 'bob' }], true],
  ] as const) {
    const { db } = scriptedDatabase([
      {
        statement: 'from "storyteller_profile_member"',
        values: [profileId, 1],
        answer: rows,
      },
    ]);
    assert.equal(
      await db.transaction((tx) => erasures.hasMember(tx, profileId)),
      expected,
    );
  }
});

test('STL-104 the records that name a revision go before its skills and it', async () => {
  const { db, queries } = scriptedDatabase([
    { statement: 'delete from "storyteller_profile_receipt"' },
    { statement: 'delete from "storyteller_profile_revision_skill"' },
    { statement: 'delete from "storyteller_profile_revision"' },
  ]);
  await db.transaction((tx) => erasures.deleteRevision(tx, id(2)));
  assert.deepEqual(
    queries().map(({ values }) => values),
    [[id(2)], [id(2)], [id(2)]],
  );
});

test('STL-104 the records that name a profile in either way go before its root', async () => {
  const { db } = scriptedDatabase([
    {
      statement:
        '"storyteller_profile_receipt"."profile_id" = $1 or "storyteller_profile_receipt"."result_profile_id" = $2',
      values: [profileId, profileId],
    },
    { statement: 'delete from "storyteller_profile" where' },
  ]);
  await db.transaction((tx) => erasures.deleteProfile(tx, profileId));
});
