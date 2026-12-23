import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  scriptedDatabase,
  storedRow,
  storedRows,
  type ExpectedStatement,
} from '@offscreen/db/testing';
import {
  createProfilePinServices,
  createStorytellerServices,
} from '../../src/index.js';
import {
  storytellerProfile,
  storytellerProfileMember,
  storytellerProfileReceipt,
  storytellerProfileRevision,
  type MemberRole,
} from '../../src/db/tables/index.js';
import { bodySha256 } from '../../src/profiles/profile-identity.rules.js';

const id = (n: number) =>
  `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const profileId = id(1);
const body = 'Narrate plainly.';
const scope = { actorId: 'alice', requestKey: 'k' };

const root = (patch: object = {}): ExpectedStatement => ({
  statement: 'from "storyteller_profile" where',
  values: [profileId],
  answer: storedRows([
    storedRow(storytellerProfile, {
      id: profileId,
      kind: 'custom',
      is_public: true,
      is_archived: false,
      ...patch,
    }),
  ]),
});
const member = (role?: MemberRole): ExpectedStatement => ({
  statement: 'select "role" from "storyteller_profile_member"',
  answer: storedRows(
    role === undefined ? [] : [storedRow(storytellerProfileMember, { role })],
  ),
});
const revisionRow = (n: number, digest = bodySha256(body)) =>
  storedRow(storytellerProfileRevision, {
    id: id(n),
    profile_id: profileId,
    revision: n,
    name: 'Dry wit',
    description: '',
    body,
    body_sha256: digest,
    presentation: {},
  });
const head = (n: number): ExpectedStatement => ({
  statement: /"storyteller_profile_revision"\."revision" desc/,
  answer: storedRows([revisionRow(n)]),
});
const exact = (n: number, digest?: string): ExpectedStatement => ({
  statement: 'from "storyteller_profile_revision" where',
  values: [profileId, id(n)],
  answer: storedRows([revisionRow(n, digest)]),
});
const missing = (n: number): ExpectedStatement => ({
  ...exact(n),
  answer: [],
});
const skills: ExpectedStatement = {
  statement: 'from "storyteller_profile_revision_skill"',
};

test('a public reader reads the current head by its revision id and no older one, and no history', async () => {
  const older = scriptedDatabase([root(), member(), exact(2), head(3)]);
  assert.deepEqual(
    await createStorytellerServices(older.db).reading.getRevision(
      'bob',
      profileId,
      id(2),
    ),
    { status: 'stale-revision' },
  );
  const current = scriptedDatabase([
    root(),
    member(),
    exact(3),
    head(3),
    skills,
  ]);
  const read = await createStorytellerServices(current.db).reading.getRevision(
    'bob',
    profileId,
    id(3),
  );
  assert.equal(read.status, 'ok');
  const history = scriptedDatabase([root(), member()]);
  assert.deepEqual(
    await createStorytellerServices(history.db).reading.listHistory(
      'bob',
      profileId,
    ),
    {
      status: 'not-available',
    },
  );
});

test('STL-21 STL-33 a captured revision that is missing or does not match its digest is an integrity failure', async () => {
  const pin = { profileId, revisionId: id(2) };
  await assert.rejects(
    createProfilePinServices().capturedRevisions.readRevision(
      scriptedDatabase([missing(2)]).db,
      pin,
    ),
    /profile revision missing/,
  );
  await assert.rejects(
    createProfilePinServices().capturedRevisions.readRevision(
      scriptedDatabase([exact(2, 'f'.repeat(64))]).db,
      pin,
    ),
    /does not match its digest/,
  );
});

test('the default is unavailable when the built-in is archived or its body does not match', async () => {
  const found = (patch: object) =>
    createProfilePinServices().defaultProfile.find(
      scriptedDatabase([
        {
          statement: 'from "storyteller_profile"',
          answer: [
            {
              id: profileId,
              kind: 'builtin',
              builtinKey: 'novelist',
              isArchived: false,
              headRevisionId: id(2),
              name: 'Novelist',
              description: '',
              body,
              bodySha256: bodySha256(body),
              presentation: {},
              ...patch,
            },
          ],
        },
      ]).db,
    );
  assert.equal((await found({})).status, 'available');
  assert.equal((await found({ isArchived: true })).status, 'unavailable');
  assert.equal((await found({ body: 'Other.' })).status, 'unavailable');
});

test('a pin of a revision the profile does not have is not selectable', async () => {
  const { db } = scriptedDatabase([root(), member('OWNER'), missing(2)]);
  assert.deepEqual(
    await db.transaction((tx) =>
      createProfilePinServices().selection.requireSelectable(tx, 'alice', {
        profileId,
        revisionId: id(2),
      }),
    ),
    { status: 'not-available' },
  );
});

test('a public reader may copy only the current head', async () => {
  const { db } = scriptedDatabase([
    { statement: 'from "storyteller_profile_receipt"' },
    root(),
    member(),
    exact(2),
    head(3),
  ]);
  assert.deepEqual(
    await createStorytellerServices(db).copies.clone({
      ...scope,
      sourceProfileId: profileId,
      sourceRevisionId: id(2),
    }),
    { status: 'stale-revision', headRevisionId: id(3) },
  );
});

test('a retried create is answered only to a member of the profile it made', async () => {
  const { db } = scriptedDatabase([
    {
      statement: 'from "storyteller_profile_receipt"',
      answer: storedRows([
        storedRow(storytellerProfileReceipt, {
          request_digest: 'f'.repeat(64),
          result_profile_id: profileId,
          result_revision_id: id(2),
        }),
      ]),
    },
    root(),
    member(),
  ]);
  assert.deepEqual(
    await createStorytellerServices(db).creation.create({
      ...scope,
      content: {
        name: 'Dry wit',
        description: '',
        body,
        presentation: {},
        skillVersionIds: [],
      },
    }),
    { status: 'not-available' },
  );
});

test('restoring a revision the profile does not have is refused', async () => {
  const { db } = scriptedDatabase([
    root(),
    member('OWNER'),
    { statement: 'from "storyteller_profile_receipt"' },
    head(3),
    missing(1),
  ]);
  assert.deepEqual(
    await createStorytellerServices(db).revisions.restore({
      ...scope,
      profileId,
      expectedRevisionId: id(3),
      sourceRevisionId: id(1),
    }),
    { status: 'revision-not-found' },
  );
});
