import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  scriptedDatabase,
  storedRow,
  storedRows,
  type ExpectedStatement,
} from '@offscreen/db/testing';
import {
  AuthorityDenied,
  createStory,
  readCurrentParticipant,
  removeMember,
  requireCurrentParticipant,
  saveConfiguration,
  setCapabilities,
} from '../../src/index.js';
import { story, storyMember, storyReceipt } from '../../src/db/tables.js';
import { intentDigest, requestIntent } from '../../src/stories/identity.js';

const id = (n: number) =>
  `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const storyId = id(1);
const alice = { userId: 'alice' };

type Capabilities = readonly [admin: boolean, read: boolean, play: boolean];

/** The story root at `revision`, or no story. */
const root = (revision?: number): ExpectedStatement => ({
  statement: 'from "story" where',
  values: [storyId],
  answer: storedRows(
    revision === undefined
      ? []
      : [
          storedRow(story, {
            id: storyId,
            managed_collection_id: id(2),
            current_configuration_revision: revision,
          }),
        ],
  ),
});
/** One member's row, or none. */
const member = (userId: string, can?: Capabilities): ExpectedStatement => ({
  statement: /"can_play" from "story_member"/,
  values: [storyId, userId],
  answer: storedRows(
    can === undefined
      ? []
      : [
          storedRow(storyMember, {
            id: id(3),
            user_id: userId,
            can_admin: can[0],
            can_read: can[1],
            can_play: can[2],
          }),
        ],
  ),
});

test('Participation: read and play each need their own capability, and an absent member is refused like one without it', async () => {
  for (const check of [requireCurrentParticipant, readCurrentParticipant]) {
    for (const [can, capability, granted] of [
      [[false, true, false], 'read', true],
      [[false, false, true], 'play', true],
      [[true, true, false], 'play', false],
      [[true, false, true], 'read', false],
      [undefined, 'read', false],
    ] as const) {
      const { db } = scriptedDatabase([member('bob', can)]);
      const checked = db.transaction((tx) =>
        check(tx, { storyId, userId: 'bob', capability }),
      );
      await (granted ? checked : assert.rejects(checked, AuthorityDenied));
    }
  }
});

const admins = (n: number): ExpectedStatement => ({
  statement: 'select count(*) from "story_member"',
  values: [storyId, true],
  answer: [{ n }],
});
const target = { storyId, userId: 'alice' };
const demoted = { ...target, canAdmin: false, canRead: true, canPlay: true };

test('Participation: the last administrator is neither removed nor stripped of administration; with another one both apply', async () => {
  const facts = (n: number) => [
    root(1),
    member('alice', [true, true, true]),
    admins(n),
  ];
  const last = scriptedDatabase(facts(1)).db;
  assert.deepEqual(await removeMember(last, alice, target), {
    kind: 'last-admin',
  });
  assert.deepEqual(await setCapabilities(last, alice, demoted), {
    kind: 'last-admin',
  });
  const { db } = scriptedDatabase([
    ...facts(2),
    { statement: 'delete from "story_member"', values: [id(3)] },
    { statement: 'update "story_member"', values: [id(3)] },
  ]);
  assert.deepEqual(await removeMember(db, alice, target), { kind: 'removed' });
  assert.deepEqual(await setCapabilities(db, alice, demoted), {
    kind: 'updated',
  });
});

test('Participation: a missing story, a non-member, a non-administrator and a missing target all get not-available', async () => {
  for (const facts of [
    [root()],
    [root(1), member('alice')],
    [root(1), member('alice', [false, true, true])],
    [root(1), member('alice', [true, true, true]), member('bob')],
  ]) {
    assert.deepEqual(
      await removeMember(scriptedDatabase(facts).db, alice, {
        storyId,
        userId: 'bob',
      }),
      { kind: 'not-available' },
    );
  }
});

const save = {
  storyId,
  expectedRevision: 1,
  key: 'k',
  direction: 'Begin.',
  references: [],
};
const { key: _, ...saved } = save;
const saveIntent = requestIntent('save-configuration', alice, {
  ...saved,
  profilePin: null,
});
const creation = {
  title: 'A story',
  profile: 'default',
  direction: 'Begin.',
  references: [],
};
const creationIntent = requestIntent('create-story', alice, creation);
const receipt = (
  action: string,
  intent: string,
  digest = intentDigest(intent),
): ExpectedStatement => ({
  statement: 'from "story_receipt"',
  values: ['alice', action, 'k'],
  answer: storedRows([
    storedRow(storyReceipt, {
      intent,
      digest,
      story_id: storyId,
      result_configuration_revision: 2,
    }),
  ]),
});
const asV1 = (intent: string) => intent.replace(/"v":2}$/, '"v":1}');

test('Idempotency: a save replays its first result after later revisions; a different or earlier-format intent conflicts, whatever its digest', async () => {
  const after = (stored: ExpectedStatement) =>
    saveConfiguration(
      scriptedDatabase([root(3), member('alice', [true, true, true]), stored])
        .db,
      alice,
      save,
    );
  assert.deepEqual(await after(receipt('save-configuration', saveIntent)), {
    kind: 'saved',
    storyId,
    configurationRevision: 2,
    replayed: true,
  });
  const other = saveIntent.replace('Begin.', 'Changed.');
  for (const stored of [
    receipt('save-configuration', other),
    receipt('save-configuration', other, intentDigest(saveIntent)),
    receipt('save-configuration', asV1(saveIntent)),
  ]) {
    assert.deepEqual(await after(stored), { kind: 'operation-conflict' });
  }
});

test('Idempotency: a creation replays for a current member, conflicts on another intent, and tells a removed member nothing', async () => {
  const again = (intent: string, can?: Capabilities) =>
    createStory(
      scriptedDatabase([
        receipt('create-story', intent),
        root(3),
        member('alice', can),
      ]).db,
      alice,
      { ...creation, operationId: 'k' },
    );
  const reader: Capabilities = [false, true, false];
  assert.deepEqual(await again(creationIntent, reader), {
    kind: 'created',
    storyId,
    configurationRevision: 2,
    replayed: true,
  });
  const other = creationIntent.replace('Begin.', 'Changed.');
  for (const intent of [other, asV1(creationIntent)]) {
    assert.deepEqual(await again(intent, reader), {
      kind: 'operation-conflict',
    });
  }
  for (const intent of [creationIntent, other]) {
    assert.deepEqual(await again(intent), { kind: 'not-available' });
  }
});
