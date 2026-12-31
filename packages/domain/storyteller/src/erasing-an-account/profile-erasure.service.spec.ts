import assert from 'node:assert/strict';
import { test } from 'vitest';
import {
  scriptedDatabase,
  storedRow,
  storedRows,
  type ExpectedStatement,
} from '@offscreen/db/testing';
import { id, profileId } from '../../test/fixtures/scripted-profiles.js';
import { storytellerProfile } from '../db/tables/index.js';
import { ProfileRepository } from '../profiles/profile.repository.js';
import { ProfileErasureRepository } from './profile-erasure.repository.js';
import { ProfileErasureService } from './profile-erasure.service.js';

const erasure = new ProfileErasureService(
  new ProfileRepository(),
  new ProfileErasureRepository(),
);

const locked: ExpectedStatement = {
  statement: /^select .* from "storyteller_profile" where/,
  answer: storedRows([
    storedRow(storytellerProfile, {
      id: profileId,
      kind: 'custom',
      is_public: false,
      is_archived: false,
    }),
  ]),
};

/** The account leaves the profile, and these are its revisions, if it has no other member. */
const left = (
  members: readonly Record<string, unknown>[],
): ExpectedStatement[] => [
  locked,
  { statement: 'delete from "storyteller_profile_member"' },
  {
    statement: 'select "user_id" from "storyteller_profile_member"',
    answer: members,
  },
];

test('STL-103 of a profile with another member only the membership goes', async () => {
  const { db, queries } = scriptedDatabase(left([{ user_id: 'bob' }]));
  await erasure.eraseAccount(db, { userId: 'a' });
  assert.deepEqual(
    queries()
      .map(({ text }) => text)
      .filter((text) => text.startsWith('delete')).length,
    1,
  );
});

test('STL-81 a profile left without a member and without a revision goes', async () => {
  const { db, queries } = scriptedDatabase([
    ...left([]),
    {
      statement: 'select "id" from "storyteller_profile_revision"',
      answer: [{ id: id(2) }],
    },
    { statement: 'delete from "storyteller_profile_receipt"' },
    { statement: 'delete from "storyteller_profile_revision_skill"' },
    { statement: 'delete from "storyteller_profile_revision"' },
    { statement: 'delete from "storyteller_profile" where' },
  ]);
  await erasure.eraseAccount(db, { userId: 'a' });
  assert.ok(
    queries().some(({ text }) =>
      text.startsWith('delete from "storyteller_profile" where'),
    ),
  );
});

test('STL-105 a failure that is not a story’s use ends the erasure', async () => {
  const { db } = scriptedDatabase([
    ...left([]),
    {
      statement: 'select "id" from "storyteller_profile_revision"',
      answer: [{ id: id(2) }],
    },
    {
      statement: 'delete from "storyteller_profile_receipt"',
      answer: new Error('lost'),
    },
  ]);
  await assert.rejects(erasure.eraseAccount(db, { userId: 'a' }));
});
