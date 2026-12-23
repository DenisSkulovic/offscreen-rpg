import type { Actor } from '@offscreen/document-collections';
import type { Db } from '@offscreen/db';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { test } from 'node:test';
import {
  scriptedDatabase,
  storedRow,
  storedRows,
  type ExpectedStatement,
  type ScriptedAnswer,
} from '@offscreen/db/testing';
import {
  storytellerProfile,
  storytellerProfileRevision,
} from '@offscreen/storyteller/db';
import {
  AuthorityDenied,
  createStoryServices,
  createStoryTransactionServices,
} from '../../src/index.js';
import {
  story,
  storyConfiguration,
  storyConfigurationReference,
  storyMember,
  storyReceipt,
} from '../../src/db/stories.table.js';
import {
  intentDigest,
  requestIntent,
} from '../../src/receipts/identity.rules.js';

const storyServices = createStoryTransactionServices();
const readCurrentParticipant = (
  ...args: Parameters<typeof storyServices.participants.readCurrent>
) => storyServices.participants.readCurrent(...args);
const requireCurrentParticipant = (
  ...args: Parameters<typeof storyServices.participants.requireCurrent>
) => storyServices.participants.requireCurrent(...args);
const createStory = (db: Db, actor: Actor, input: unknown) =>
  createStoryServices(db).creator.create(actor, input);
const removeMember = (db: Db, actor: Actor, input: unknown) =>
  createStoryServices(db).members.remove(actor, input);
const saveConfiguration = (db: Db, actor: Actor, input: unknown) =>
  createStoryServices(db).configurations.save(actor, input);
const setCapabilities = (db: Db, actor: Actor, input: unknown) =>
  createStoryServices(db).members.setCapabilities(actor, input);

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

test('STY-24 STY-25 STY-44 Participation: read and play each need their own capability, and an absent member is refused like one without it', async () => {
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

test('STY-26 Participation: the last administrator is neither removed nor stripped of administration; with another one both apply', async () => {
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

test('STY-26 STY-44 Participation: a missing story, a non-member, a non-administrator and a missing target all get not-available', async () => {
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

test('STY-29 STY-30 Idempotency: a save replays its first result after later revisions; a different or earlier-format intent conflicts, whatever its digest', async () => {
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

test('STY-29 STY-31 Idempotency: a creation replays for a current member, conflicts on another intent, and tells a removed member nothing', async () => {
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

test('Participation: a member change by a malformed actor or for a malformed target is invalid input before any query', async () => {
  const { db } = scriptedDatabase();
  for (const [actor, input] of [
    [{ userId: '' }, demoted],
    [alice, { ...demoted, storyId: 'nope' }],
  ] as const) {
    const { storyId: of, userId } = input;
    for (const refused of [
      await removeMember(db, actor, { storyId: of, userId }),
      await setCapabilities(db, actor, input),
    ]) {
      assert.equal(refused.kind, 'invalid-input');
    }
  }
});

test('Participation: a creation or a save by a malformed actor is invalid input before any query', async () => {
  const { db } = scriptedDatabase();
  const nobody = { userId: '' };
  for (const refused of [
    await createStory(db, nobody, { ...creation, operationId: 'k' }),
    await saveConfiguration(db, nobody, save),
  ]) {
    assert.equal(refused.kind, 'invalid-input');
  }
});

const administrator = member('alice', [true, true, true]);
const unused = (action: string): ExpectedStatement => ({
  statement: 'from "story_receipt"',
  values: ['alice', action, 'k'],
});

test('STY-18 Configuration revisions: only a current administrator of an existing story saves, and only on the current revision', async () => {
  for (const [facts, outcome] of [
    [[root()], { kind: 'not-available' }],
    [[root(1), member('alice')], { kind: 'not-available' }],
    [
      [root(1), member('alice', [false, true, true])],
      { kind: 'not-available' },
    ],
    [
      [root(3), administrator, unused('save-configuration')],
      { kind: 'stale-revision', currentRevision: 3 },
    ],
  ] as const) {
    assert.deepEqual(
      await saveConfiguration(scriptedDatabase(facts).db, alice, save),
      outcome,
    );
  }
});

const chosen = { profileId: id(7), revisionId: id(8) };
/** The chosen profile's root as the selection locks it, or no profile. */
const profileRoot = (kind?: 'builtin' | 'custom'): ExpectedStatement => ({
  statement: 'from "storyteller_profile" where',
  values: [chosen.profileId],
  answer: storedRows(
    kind === undefined
      ? []
      : [
          storedRow(storytellerProfile, {
            id: chosen.profileId,
            kind,
            is_public: true,
            is_archived: false,
          }),
        ],
  ),
});
const noRole: ExpectedStatement = {
  statement: 'from "storyteller_profile_member"',
  values: [chosen.profileId, 'alice'],
};
/** A built-in profile that has the chosen revision. */
const selectable = [
  profileRoot('builtin'),
  noRole,
  {
    statement: 'from "storyteller_profile_revision"',
    values: [chosen.profileId, chosen.revisionId],
    answer: storedRows([
      storedRow(storytellerProfileRevision, { id: chosen.revisionId }),
    ]),
  },
];
const noCollection = (collectionId: string): ExpectedStatement => ({
  statement: 'from "document_collection"',
  values: [collectionId],
});

const carried = { collectionId: id(9), edition: 3 };
/** What a save by an administrator reads of the current revision, whose prompt was edited. */
const current: ExpectedStatement[] = [
  root(1),
  administrator,
  unused('save-configuration'),
  {
    statement: 'from "story_configuration" where',
    values: [storyId, 1],
    answer: storedRows([
      storedRow(storyConfiguration, {
        profile_id: id(4),
        profile_revision_id: id(5),
        storyteller_prompt: 'Like a pirate.',
      }),
    ]),
  },
];
const carriedReference: ExpectedStatement = {
  statement: 'from "story_configuration_reference"',
  values: [storyId, 1],
  answer: storedRows([
    storedRow(storyConfigurationReference, {
      collection_id: carried.collectionId,
      edition: carried.edition,
      alias: 'the-bell',
    }),
  ]),
};
/** The save up to the receipt it writes. */
const saving = (written: ScriptedAnswer) =>
  scriptedDatabase([
    ...current,
    carriedReference,
    {
      statement: 'insert into "story_configuration"',
      values: [storyId, 2, id(4), id(5), 'Like a pirate.'],
      times: 1,
    },
    { statement: 'update "story"', values: [2, storyId], times: 1 },
    {
      statement: 'insert into "story_receipt"',
      values: ['alice', 'k', 'save-configuration', storyId, 2],
      answer: written,
    },
  ]);

test('STY-10 a save that names no profile appends the next revision with the same pin and storyteller prompt', async () => {
  assert.deepEqual(
    await saveConfiguration(saving([{ key: 'k' }]).db, alice, save),
    {
      kind: 'saved',
      storyId,
      configurationRevision: 2,
      replayed: false,
    },
  );
});

test('Idempotency: a save whose key a concurrent save took conflicts and rolls back; a lost connection is no refusal', async () => {
  const taken = saving([]);
  assert.deepEqual(await saveConfiguration(taken.db, alice, save), {
    kind: 'operation-conflict',
  });
  assert.equal(taken.statements.at(-1)?.text, 'rollback');
  const lost = new Error('connection lost');
  await assert.rejects(
    saveConfiguration(saving(lost).db, alice, save),
    (error: Error) => error.cause === lost,
  );
});

test('Idempotency: a creation whose story is gone tells nothing, and one whose managed collection another request made conflicts', async () => {
  const input = { ...creation, operationId: 'k' };
  const gone = scriptedDatabase([
    receipt('create-story', creationIntent),
    root(),
  ]);
  assert.deepEqual(await createStory(gone.db, alice, input), {
    kind: 'not-available',
  });
  const foreign = scriptedDatabase([
    unused('create-story'),
    { statement: 'insert into "document_collection"' },
    {
      statement: 'from "document_collection"',
      values: ['alice'],
      answer: [{ id: id(6), digest: 'of another request' }],
    },
  ]);
  assert.deepEqual(await createStory(foreign.db, alice, input), {
    kind: 'operation-conflict',
  });
});

test('Configuration revisions: a changed profile or a new reference that is not eligible refuses the save', async () => {
  for (const [facts, change, kind] of [
    [[profileRoot()], { profilePin: chosen }, 'not-available'],
    [[profileRoot('custom'), noRole], { profilePin: chosen }, 'copy-first'],
    [
      [carriedReference, noCollection(id(10))],
      { references: [carried, { collectionId: id(10), edition: 0 }] },
      'not-available',
    ],
  ] as const) {
    // A write is none of these statements, so it would be refused.
    const { db } = scriptedDatabase([...current, ...facts]);
    assert.deepEqual(
      await saveConfiguration(db, alice, { ...save, ...change }),
      { kind },
    );
  }
});

test('STY-10 STY-19 Configuration revisions: a save with another profile drops the storyteller prompt and carries an unchanged reference under its alias without a recheck', async () => {
  const { db } = scriptedDatabase([
    ...current,
    ...selectable,
    carriedReference,
    {
      statement: 'insert into "story_configuration"',
      values: [storyId, 2, chosen.profileId, chosen.revisionId, null],
      times: 1,
    },
    {
      statement: 'insert into "story_configuration_reference"',
      values: [storyId, 2, carried.collectionId, carried.edition, 'the-bell'],
    },
    { statement: 'update "story"', values: [2, storyId] },
    { statement: 'insert into "story_receipt"', answer: [{ key: 'k' }] },
  ]);
  const result = await saveConfiguration(db, alice, {
    ...save,
    profilePin: chosen,
    references: [carried],
  });
  assert.equal(result.kind, 'saved');
});

test('STY-10 a save with a newer revision of the same profile keeps the storyteller prompt', async () => {
  const { db } = scriptedDatabase([
    ...current.slice(0, 3),
    {
      statement: 'from "story_configuration" where',
      answer: storedRows([
        storedRow(storyConfiguration, {
          profile_id: chosen.profileId,
          profile_revision_id: id(5),
          storyteller_prompt: 'Like a pirate.',
        }),
      ]),
    },
    ...selectable,
    carriedReference,
    {
      statement: 'insert into "story_configuration"',
      values: [2, chosen.profileId, chosen.revisionId, 'Like a pirate.'],
    },
    { statement: 'update "story"', values: [2, storyId] },
    { statement: 'insert into "story_receipt"', answer: [{ key: 'k' }] },
  ]);
  const result = await saveConfiguration(db, alice, {
    ...save,
    profilePin: chosen,
  });
  assert.equal(result.kind, 'saved');
});

/** A creation under an unused key, up to its owner member. */
const beginning: ExpectedStatement[] = [
  unused('create-story'),
  { statement: 'insert into "document_collection"', answer: [{ id: id(6) }] },
  { statement: 'insert into "collection_edition"', values: ['A story'] },
  { statement: 'insert into "story"', values: ['A story', 'active'] },
  { statement: 'insert into "story_member"', values: ['alice', true] },
];
/** The current default profile, or none. */
const defaultHead = (exists: boolean): ExpectedStatement => ({
  statement: 'from "storyteller_profile" inner join',
  answer: exists
    ? [
        {
          profileId: chosen.profileId,
          kind: 'builtin',
          builtinKey: 'novelist',
          isArchived: false,
          headRevisionId: chosen.revisionId,
          name: 'Novelist',
          description: '',
          body: 'Write.',
          bodySha256: createHash('sha256').update('Write.').digest('hex'),
          presentation: {},
        },
      ]
    : [],
});
/** One collection the actor may read, adopted at its current edition. */
const adoptable = (
  collectionId: string,
  edition: number,
  title: string,
): ExpectedStatement[] => [
  {
    statement: 'from "document_collection"',
    values: [collectionId],
    answer: [
      {
        id: collectionId,
        mode: 'ordinary',
        retiredAt: null,
        managerScopeId: null,
      },
    ],
  },
  {
    statement: 'from "collection_grant"',
    values: [collectionId, 'alice'],
    answer: [{ role: 'reader' }],
  },
  {
    statement: 'from "collection_edition"',
    values: [collectionId],
    answer: [{ edition, title }],
  },
  {
    statement: 'from collection_document_version',
    values: [collectionId, edition],
  },
  {
    statement: 'insert into "collection_indexed_edition"',
    values: [collectionId, edition],
  },
];
const pinned = { ...creation, profile: chosen, operationId: 'k' };

test('STY-5 STY-15 a refused creation names the profile or the position of the reference, and rolls back', async () => {
  for (const [facts, change, outcome] of [
    [
      [profileRoot()],
      {},
      { kind: 'not-available', subject: { kind: 'profile' } },
    ],
    [
      [defaultHead(false)],
      { profile: 'default' },
      { kind: 'not-available', subject: { kind: 'profile' } },
    ],
    [[profileRoot('custom'), noRole], {}, { kind: 'copy-first' }],
    [
      [...selectable, noCollection(id(9))],
      { references: [id(10), id(9)] },
      { kind: 'not-available', subject: { kind: 'reference', position: 1 } },
    ],
    [
      [...selectable, noCollection(id(9))],
      { references: [id(9), id(10)] },
      { kind: 'not-available', subject: { kind: 'reference', position: 0 } },
    ],
  ] as const) {
    const { db, statements } = scriptedDatabase([...beginning, ...facts]);
    assert.deepEqual(
      await createStory(db, alice, { ...pinned, ...change }),
      outcome,
    );
    assert.equal(statements.at(-1)?.text, 'rollback');
  }
});

test('STY-16 Creation: default is the current default revision, and each reference its current edition under an alias of its own, in request order', async () => {
  const referenced: unknown[] = [];
  const { db } = scriptedDatabase([
    ...beginning,
    defaultHead(true),
    ...selectable,
    {
      statement: "current_setting('transaction_isolation')",
      answer: [{ level: 'read committed' }],
    },
    ...adoptable(id(10), 2, 'The Bell'),
    ...adoptable(id(9), 5, 'The bell!'),
    {
      statement: 'insert into "story_configuration"',
      values: [1, chosen.profileId, chosen.revisionId],
    },
    {
      statement: 'insert into "story_configuration_reference"',
      answer: ({ values }) => {
        referenced.push(...values);
        return [];
      },
    },
    { statement: 'insert into "story_receipt"', answer: [{ key: 'k' }] },
  ]);
  const result = await createStory(db, alice, {
    ...pinned,
    profile: 'default',
    references: [id(10), id(9)],
  });
  assert.ok(result.kind === 'created');
  assert.deepEqual(referenced, [
    ...[result.storyId, 1, id(10), 2, 'the-bell'],
    ...[result.storyId, 1, id(9), 5, 'the-bell-2'],
  ]);
});

test('Idempotency: a creation that loses to a concurrent identical one replays its story; a lost connection is no refusal', async () => {
  let digest: unknown;
  const { db } = scriptedDatabase([
    { ...unused('create-story'), times: 1 },
    {
      statement: 'insert into "document_collection"',
      answer: ({ values }) => {
        digest = values.find((v) => /^[0-9a-f]{64}$/.test(String(v)));
        return [];
      },
    },
    {
      statement: 'from "document_collection"',
      answer: () => [{ id: id(6), digest }],
    },
    receipt('create-story', creationIntent),
    root(2),
    administrator,
  ]);
  assert.deepEqual(
    await createStory(db, alice, { ...creation, operationId: 'k' }),
    { kind: 'created', storyId, configurationRevision: 2, replayed: true },
  );
  const lost = new Error('connection lost');
  await assert.rejects(
    createStory(
      scriptedDatabase([{ ...unused('create-story'), answer: lost }]).db,
      alice,
      pinned,
    ),
    (error: Error) => error.cause === lost,
  );
});

test('Idempotency: a creation commits under its key, and conflicts and rolls back when the key was taken meanwhile', async () => {
  for (const [written, kind, end] of [
    [[{ key: 'k' }], 'created', 'commit'],
    [[], 'operation-conflict', 'rollback'],
  ] as const) {
    const { db, statements } = scriptedDatabase([
      ...beginning,
      ...selectable,
      {
        statement: 'insert into "story_configuration"',
        values: [1, chosen.profileId, chosen.revisionId],
      },
      {
        statement: 'insert into "story_receipt"',
        values: ['alice', 'k', 'create-story', 1],
        answer: written,
      },
    ]);
    assert.equal((await createStory(db, alice, pinned)).kind, kind);
    assert.equal(statements.at(-1)?.text, end);
  }
});
