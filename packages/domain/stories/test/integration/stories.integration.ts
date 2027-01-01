import type { Actor } from '@offscreen/document-collections';
// Stories' commands against PostgreSQL. Requires DB_TEST_ADMIN_URL.
import assert from 'node:assert/strict';
import { afterAll, beforeAll, test } from 'vitest';
import { randomUUID } from 'node:crypto';
import type { Client } from 'pg';
import { createDocumentCollectionServices } from '@offscreen/document-collections';
import {
  type ProfileContent,
  createStorytellerServices,
} from '@offscreen/storyteller';
import type { Db } from '@offscreen/db';
import {
  createTestDatabase,
  type TestDatabase,
} from '@offscreen/db/test-database';
import {
  AuthorityDenied,
  StoryCreationRefused,
  createStoryServices,
} from '../../src/index.js';
import { must } from '../fixtures/must.js';

const storyServices = createStoryServices();
const createStoryInTransaction = (
  ...args: Parameters<typeof storyServices.creation.createInTransaction>
) => storyServices.creation.createInTransaction(...args);
const readCaptureForAdmission = (
  ...args: Parameters<typeof storyServices.captures.readForAdmission>
) => storyServices.captures.readForAdmission(...args);
const requireCurrentParticipant = (
  ...args: Parameters<typeof storyServices.members.requireCurrent>
) => storyServices.members.requireCurrent(...args);
const createStory = (db: Db, actor: Actor, input: unknown) =>
  createStoryServices().creation.create(db, actor, input);
const removeMember = (db: Db, actor: Actor, input: unknown) =>
  createStoryServices().members.remove(db, actor, input);
const saveConfiguration = (db: Db, actor: Actor, input: unknown) =>
  createStoryServices().configurations.save(db, actor, input);
const setCapabilities = (db: Db, actor: Actor, input: unknown) =>
  createStoryServices().members.setCapabilities(db, actor, input);

let fx: TestDatabase;
let db: Db;
let admin: Client;
let n = 0;
const key = () =>
  `key-${String(++n)}-${Math.random().toString(16).slice(2, 8)}`;
const alice = { userId: 'alice' };

beforeAll(async () => {
  fx = await createTestDatabase();
  db = fx.db;
  admin = await fx.openClient('owner');
});
afterAll(async () => {
  // `before` may have failed: then there is nothing to close.
  const made: { fx?: TestDatabase } = { fx };
  await made.fx?.close();
});

const countOf = async (table: string) =>
  must(
    (
      await admin.query<{ c: number }>(
        `select count(*)::int as c from ${table}`,
      )
    ).rows[0],
  ).c;
async function counts() {
  return {
    document_collection: await countOf('document_collection'),
    story: await countOf('story'),
    story_member: await countOf('story_member'),
    story_configuration: await countOf('story_configuration'),
    story_configuration_reference: await countOf(
      'story_configuration_reference',
    ),
    story_receipt: await countOf('story_receipt'),
  };
}
const rows = async <
  R extends Record<string, unknown> = Record<string, unknown>,
>(
  text: string,
  params: unknown[] = [],
) => (await admin.query<R>(text, params)).rows;

const content = (body = 'Narrate plainly.'): ProfileContent => ({
  name: 'Dry wit',
  description: 'A test profile',
  body,
  presentation: {},
  skillVersionIds: [],
});
async function newProfile(owner: string) {
  const r = await createStorytellerServices().creation.create(db, {
    actorId: owner,
    requestKey: key(),
    content: content(),
  });
  assert.equal(r.status, 'applied', JSON.stringify(r));
  if (!r.revisionId) {
    throw new Error('unreachable');
  }
  return { profileId: r.profileId, revisionId: r.revisionId };
}
async function newSource(owner = alice, title = 'Lore') {
  const r =
    await createDocumentCollectionServices().collections.createCollection(
      db,
      owner,
      {
        operationId: randomUUID(),
        title,
      },
    );
  assert.equal(r.kind, 'created');
  return { collectionId: r.collectionId, edition: 0 };
}
const retire = (collectionId: string) =>
  admin.query(
    'update document_collection set retired_at = now() where id = $1',
    [collectionId],
  );

interface Pin {
  profileId: string;
  revisionId: string;
}
/** A creation names its sources by collection id (a fixture source stands for its collection). */
const input = (
  pin: Pin | 'default',
  extra: { references?: readonly { collectionId: string }[] } & Record<
    string,
    unknown
  > = {},
): Record<string, unknown> => {
  const { references = [], ...rest } = extra;
  return {
    operationId: key(),
    profile: pin,
    direction: 'Begin at dawn.',
    references: references.map((r) => r.collectionId),
    ...rest,
  };
};
async function made(actor: { userId: string }, i: Record<string, unknown>) {
  const r = await createStory(db, actor, i);
  assert.equal(r.kind, 'created', JSON.stringify(r));
  return r;
}
const save = (
  actor: { userId: string },
  storyId: string,
  expectedRevision: number,
  extra: Record<string, unknown> = {},
) =>
  saveConfiguration(db, actor, {
    storyId,
    expectedRevision,
    key: key(),
    ...extra,
  });
const addMember = (
  storyId: string,
  userId: string,
  caps = [false, true, true],
) =>
  admin.query(
    'insert into story_member (id, story_id, user_id, can_admin, can_read, can_play) values (gen_random_uuid(), $1, $2, $3, $4, $5)',
    [storyId, userId, ...caps],
  );
type Locked = 'story' | 'document_collection';

/**
 * Runs both at once with `first` ahead of `second` in line for one row's lock: a session of the
 * test holds it, and lets go once both are seen waiting.
 */
async function inLine<A, B>(
  table: Locked,
  id: string,
  first: () => Promise<A>,
  second: () => Promise<B>,
): Promise<[A, B]> {
  const holder = await fx.openClient('owner');
  try {
    await holder.query('begin');
    await holder.query(`select 1 from ${table} where id = $1 for update`, [id]);
    const ahead = first();
    await fx.waitUntilBlocked(1);
    const behind = second();
    await fx.waitUntilBlocked(2);
    await holder.query('commit');
    return await Promise.all([ahead, behind]);
  } finally {
    await holder.end();
  }
}

test('STY-17 two identical creations at once converge on one story', async () => {
  const src = await newSource();
  const i = input(await newProfile('alice'), { references: [src] });
  const before = await counts();
  // Neither finds a receipt: the first waits for its source, the second for the first one's Library.
  const create = () => createStory(db, alice, i);
  const [a, b] = await inLine(
    'document_collection',
    src.collectionId,
    create,
    create,
  );
  assert.ok(
    a.kind === 'created' && b.kind === 'created',
    JSON.stringify([a, b]),
  );
  assert.equal(a.storyId, b.storyId);
  assert.deepEqual([a.replayed, b.replayed].sort(), [false, true]);
  assert.deepEqual(await counts(), {
    document_collection: before.document_collection + 1,
    story: before.story + 1,
    story_member: before.story_member + 1,
    story_configuration: before.story_configuration + 1,
    story_configuration_reference: before.story_configuration_reference + 1,
    story_receipt: before.story_receipt + 1,
  });
});

test('STY-73 no column of the record of a start or of a save holds a word of the request', async () => {
  const pin = await newProfile('alice');
  const src = await newSource(alice, 'Quetzal atlas');
  const words = {
    direction: 'A quetzal wakes.',
    storytellerPrompt: 'Speak of the quetzal.',
    references: [src],
  };
  const story = await made(alice, input(pin, words));
  const saved = await save(alice, story.storyId, 1);
  assert.equal(saved.kind, 'saved');
  const records = await rows<{ whole: string }>(
    'select record::text as whole from story_receipt as record where story_id = $1',
    [story.storyId],
  );
  assert.equal(records.length, 2);
  for (const { whole } of records) {
    assert.doesNotMatch(whole, /quetzal/i);
  }
});

test('STY-52 of two different creations at once under one key one is an operation-conflict, and no collection is left over', async () => {
  const src = await newSource();
  const j = input(await newProfile('alice'), { references: [src] });
  const mid = await counts();
  const results = await inLine(
    'document_collection',
    src.collectionId,
    () => createStory(db, alice, j),
    () => createStory(db, alice, { ...j, direction: 'Different.' }),
  );
  assert.deepEqual(results.map((r) => r.kind).sort(), [
    'created',
    'operation-conflict',
  ]);
  const after = await counts();
  assert.equal(after.document_collection, mid.document_collection + 1);
  assert.equal(after.story, mid.story + 1);
});

test('STY-32 STY-41 of two saves at once from one revision the first is saved and the second is stale', async () => {
  const s = await made(alice, input(await newProfile('alice')));
  const first = await newProfile('alice');
  const second = await newProfile('alice');
  const [a, b] = await inLine(
    'story',
    s.storyId,
    () => save(alice, s.storyId, 1, { profilePin: first }),
    () => save(alice, s.storyId, 1, { profilePin: second }),
  );
  assert.equal(a.kind, 'saved');
  assert.deepEqual(b, { kind: 'stale-revision', currentRevision: 2 });
  assert.equal((await captured(s.storyId)).profile.profileId, first.profileId);
});

test('STY-5 STY-16 a source whose reader is removed at the same time is adopted before the removal, or not at all', async () => {
  const bob = { userId: 'bob' };
  const pin = await newProfile('alice');
  /** Bob's collection that Alice may still read, and her start of a story with it. */
  const readable = async () => {
    const src = await newSource(bob);
    const { collections } = createDocumentCollectionServices();
    const member = {
      collectionId: src.collectionId,
      userId: alice.userId,
    };
    const added = await collections.setRole(db, bob, {
      ...member,
      operationId: randomUUID(),
      role: 'reader',
    });
    assert.equal(added.kind, 'grant-added');
    const start = input(pin, { references: [src] });
    return {
      ...src,
      adopt: () => createStory(db, alice, start),
      remove: () =>
        collections.revokeRole(db, bob, {
          ...member,
          operationId: randomUUID(),
        }),
    };
  };

  const kept = await readable();
  const [created, removedAfter] = await inLine(
    'document_collection',
    kept.collectionId,
    kept.adopt,
    kept.remove,
  );
  assert.ok(created.kind === 'created', JSON.stringify(created));
  assert.equal(removedAfter.kind, 'grant-revoked');
  assert.equal((await storyState(created.storyId))?.refs, 1);

  const lost = await readable();
  const before = await counts();
  const [removedBefore, refused] = await inLine(
    'document_collection',
    lost.collectionId,
    lost.remove,
    lost.adopt,
  );
  assert.deepEqual(
    [removedBefore.kind, refused.kind],
    ['grant-revoked', 'not-available'],
  );
  assert.deepEqual(await counts(), before);
});

test('STY-56 STY-45 a save changes the profile alone: the Story Prompt and the references of a retired source go on unchanged, and a save that names either is refused', async () => {
  const src = await newSource(alice, 'Almanac');
  const direction = 'quote " back\\slash \n \u{1F600} \u0001';
  const s = await made(
    alice,
    input(await newProfile('alice'), { direction, references: [src] }),
  );
  await retire(src.collectionId);
  const other = await newProfile('alice');
  const before = await counts();
  for (const named of [
    { direction, references: [src] },
    { direction },
    { references: [src] },
  ]) {
    const refused = await save(alice, s.storyId, 1, {
      profilePin: other,
      ...named,
    });
    assert.equal(refused.kind, 'invalid-input');
  }
  assert.deepEqual(await counts(), before);

  const saved = await save(alice, s.storyId, 1, { profilePin: other });
  assert.equal(saved.kind, 'saved', JSON.stringify(saved));
  const first = await captured(s.storyId, 1);
  const next = await captured(s.storyId, 2);
  assert.equal(next.profile.profileId, other.profileId);
  assert.equal(next.direction, direction);
  assert.deepEqual(next.references, first.references);
});

/** Revision, pointer and reference count of one story. */
const storyState = async (storyId: string) =>
  (
    await rows(
      `select s.current_configuration_revision as pointer,
              (select max(revision) from story_configuration where story_id = s.id) as revision,
              (select count(*)::int from story_configuration_reference where story_id = s.id) as refs
       from story s where s.id = $1`,
      [storyId],
    )
  )[0];

test('STY-52 4 concurrent saves of one actor and key on two stories: one saved, one operation-conflict, the loser unchanged', async () => {
  const pin = await newProfile('alice');
  const one = await made(alice, input(pin));
  const two = await made(alice, input(pin));
  const other = await newProfile('alice');
  const sharedKey = key();
  // Both saves choose the same other profile. Holding its row parks each one after its
  // receipt lookup and before its receipt insert, so the two receipt inserts truly overlap.
  const gate = await fx.openClient('owner');
  try {
    await gate.query('begin');
    await gate.query(
      'select 1 from storyteller_profile where id = $1 for update',
      [other.profileId],
    );
    const choose = { key: sharedKey, profilePin: other };
    const saves = Promise.all([
      save(alice, one.storyId, 1, choose),
      save(alice, two.storyId, 1, choose),
    ]);
    await fx.waitUntilBlocked(2);
    await gate.query('commit');
    const results = await saves;
    assert.deepEqual(results.map((r) => r.kind).sort(), [
      'operation-conflict',
      'saved',
    ]);
    const loser = results[0].kind === 'saved' ? two : one;
    assert.deepEqual(await storyState(loser.storyId), {
      pointer: 1,
      revision: 1,
      refs: 0,
    });
    assert.equal(
      (
        await rows('select 1 from story_receipt where story_id = $1', [
          loser.storyId,
        ])
      ).length,
      1, // its creation receipt only
    );
  } finally {
    await gate.end();
  }
});

test('6 NEGATIVE: the composite FK rejects a mismatched (profile, revision) pair', async () => {
  const a = await newProfile('alice');
  const b = await newProfile('alice');
  const s = await made(alice, input(a));
  await assert.rejects(
    admin.query(
      `insert into story_configuration (story_id, revision, profile_id, profile_revision_id, direction)
       values ($1, 99, $2, $3, '""')`,
      [s.storyId, a.profileId, b.revisionId],
    ),
    (e: { code?: string; constraint?: string }) =>
      e.code === '23503' &&
      e.constraint === 'story_configuration_profile_revision_fkey',
  );
  await admin.query(
    `insert into story_configuration (story_id, revision, profile_id, profile_revision_id, direction)
     values ($1, 98, $2, $3, '""')`,
    [s.storyId, a.profileId, a.revisionId],
  );
});

test('STY-25 STY-61 7 a check while the story is locked blocks removeMember until it commits; then a new check is refused', async () => {
  const pin = await newProfile('alice');
  const s = await made(alice, input(pin));
  await addMember(s.storyId, 'bob', [false, true, true]);
  let release!: () => void;
  const gate = new Promise<void>((r) => (release = r));
  let held!: () => void;
  const holding = new Promise<void>((r) => (held = r));
  const checker = db.transaction(async (tx) => {
    await storyServices.stories.lockRoot(tx, s.storyId);
    await requireCurrentParticipant(tx, {
      storyId: s.storyId,
      userId: 'bob',
      capability: 'play',
    });
    held();
    await gate;
  });
  await holding;
  let removed = false;
  const removal = removeMember(db, alice, {
    storyId: s.storyId,
    userId: 'bob',
  }).then((r) => {
    removed = true;
    return r;
  });
  await fx.waitUntilBlocked();
  const wasRemoved = removed;
  release();
  assert.equal(wasRemoved, false);
  await checker;
  assert.equal((await removal).kind, 'removed');
  await assert.rejects(
    db.transaction((tx) =>
      requireCurrentParticipant(tx, {
        storyId: s.storyId,
        userId: 'bob',
        capability: 'play',
      }),
    ),
    AuthorityDenied,
  );
});

test('STY-26 7 changing or removing one member leaves every other member of this and other stories as they were', async () => {
  const pin = await newProfile('alice');
  const s = await made(alice, input(pin));
  const other = await made(alice, input(pin));
  for (const { storyId } of [s, other]) {
    await addMember(storyId, 'bob', [false, true, true]);
    await addMember(storyId, 'carol', [false, true, true]);
  }
  const members = async () =>
    (
      await admin.query<{ member: string }>(
        `select concat_ws(' ', case story_id when $1 then 'this' else 'other' end, user_id,
           can_admin, can_read, can_play) as member
         from story_member where story_id in ($1, $2) order by 1`,
        [s.storyId, other.storyId],
      )
    ).rows.map((row) => row.member);
  const untouched = [
    'other alice t t t',
    'other bob f t t',
    'other carol f t t',
    'this alice t t t',
  ];
  assert.deepEqual(
    await setCapabilities(db, alice, {
      storyId: s.storyId,
      userId: 'bob',
      canAdmin: false,
      canRead: true,
      canPlay: false,
    }),
    { kind: 'updated' },
  );
  assert.deepEqual(await members(), [
    ...untouched,
    'this bob f t f',
    'this carol f t t',
  ]);
  assert.deepEqual(
    await removeMember(db, alice, { storyId: s.storyId, userId: 'bob' }),
    { kind: 'removed' },
  );
  assert.deepEqual(await members(), [...untouched, 'this carol f t t']);
});

test('STY-60 7 a member who is no administrator does not make the last administrator removable', async () => {
  const s = await made(alice, input(await newProfile('alice')));
  await addMember(s.storyId, 'bob', [false, true, true]);
  assert.deepEqual(
    await removeMember(db, alice, { storyId: s.storyId, userId: 'alice' }),
    { kind: 'last-admin' },
  );
});

test('STY-7 STY-8 STY-23 an admitted revision is captured whole after later saves', async () => {
  const pin = await newProfile('alice');
  const src = await newSource(alice, 'Atlas');
  const s = await made(alice, input(pin, { references: [src] }));
  const chosen = await newProfile('alice');
  const admitted = await save(alice, s.storyId, 1, { profilePin: chosen });
  assert.equal(admitted.kind, 'saved');
  const later = await save(alice, s.storyId, 2, { profilePin: pin });
  assert.equal(later.kind, 'saved');

  const [row] = await rows<{ managed_collection_id: string }>(
    'select managed_collection_id from story where id = $1',
    [s.storyId],
  );
  assert.deepEqual(await captured(s.storyId, 2), {
    storyId: s.storyId,
    libraryId: must(row).managed_collection_id,
    configurationRevision: 2,
    direction: 'Begin at dawn.',
    storytellerPrompt: null,
    profile: {
      ...chosen,
      revision: 1,
      body: content().body,
      skillVersionIds: [],
    },
    references: [
      {
        adoptionId: `${src.collectionId}@0`,
        collectionId: src.collectionId,
        edition: 0,
        alias: 'atlas',
      },
    ],
  });
  const current = await captured(s.storyId);
  assert.equal(current.configurationRevision, 3);
  assert.equal(current.profile.profileId, pin.profileId);
  assert.equal(
    await storyServices.stories.readConfigurationRevision(db, s.storyId),
    3,
  );
});

test('STY-23 a newer revision of the profile does not reach the configuration that pins an older one', async () => {
  const pin = await newProfile('alice');
  const s = await made(alice, input(pin));
  const later = await createStorytellerServices().changes.save(db, {
    actorId: 'alice',
    profileId: pin.profileId,
    requestKey: key(),
    expectedRevisionId: pin.revisionId,
    content: content('Another body.'),
  });
  assert.equal(later.status, 'applied');
  const { profile } = await captured(s.storyId);
  assert.equal(profile.revisionId, pin.revisionId);
  assert.equal(profile.body, content().body);
});

test('STY-14 a caller rollback after a successful creation leaves no rows', async () => {
  const pin = await newProfile('alice');
  const src = await newSource();
  const before = await counts();
  await assert.rejects(
    db.transaction(async (tx) => {
      const r = await createStoryInTransaction(
        tx,
        alice,
        input(pin, { references: [src] }),
      );
      assert.equal(r.kind, 'created');
      throw new Error('caller rollback');
    }),
    /caller rollback/,
  );
  assert.deepEqual(await counts(), before);
});

test('STY-14 a caller that swallows a refusal after the first write still commits nothing of the creation', async () => {
  const gone = await newSource();
  await retire(gone.collectionId);
  const pin = await newProfile('alice');
  const before = await counts();
  await db.transaction(async (tx) => {
    await assert.rejects(
      createStoryInTransaction(tx, alice, input(pin, { references: [gone] })),
      StoryCreationRefused,
    );
    // The caller goes on and commits.
  });
  assert.deepEqual(await counts(), before);
});

test('STY-54 STY-76 a Story Prompt with NUL is refused at creation and at a change, and nothing is stored', async () => {
  const pin = await newProfile('alice');
  const direction = 'A lamp \0 burns.';
  const before = await counts();
  for (const refused of [{ direction }, { preparedDirection: direction }]) {
    const answer = await createStory(db, alice, input(pin, refused));
    assert.equal(answer.kind, 'invalid-input');
  }
  assert.deepEqual(await counts(), before);

  const { storyId } = await made(alice, input(pin));
  const changed = await db.transaction((tx) =>
    storyServices.configurations.changeDirection(tx, {
      storyId,
      expectedRevision: 1,
      direction,
    }),
  );
  assert.equal(changed.kind, 'invalid-input');
  assert.deepEqual(await revisions(storyId), [[1, 'Begin at dawn.']]);
});

test('STY-46 a direction at its bound comes back exactly, with control characters, quotes and characters outside the basic plane', async () => {
  const direction = 'quote " back\\slash \n \u{1F600} \u0001'.padEnd(
    24000,
    '\u0001',
  );
  const s = await made(alice, input(await newProfile('alice'), { direction }));
  assert.equal((await captured(s.storyId)).direction, direction);
});

const captured = (storyId: string, revision?: number) =>
  db.transaction((tx) => readCaptureForAdmission(tx, storyId, revision));

test('STY-46 STY-68 a storyteller prompt at its bound of bytes is accepted by the database and kept exactly', async () => {
  const storytellerPrompt = '  "Arr"\n'.padEnd(4100, '\u00e9');
  assert.equal(Buffer.byteLength(storytellerPrompt), 8192);
  const s = await made(
    alice,
    input(await newProfile('alice'), { storytellerPrompt }),
  );
  assert.equal(
    (await captured(s.storyId)).storytellerPrompt,
    storytellerPrompt,
  );
});

const revisions = async (storyId: string) =>
  (
    await rows<{ revision: number; direction: string }>(
      'select revision, direction from story_configuration where story_id = $1 order by revision',
      [storyId],
    )
  ).map((row) => [row.revision, JSON.parse(row.direction) as unknown]);

test('STY-81 a prepared Story Prompt is revision 1, and the request’s own becomes revision 2 when it differs', async () => {
  const pin = await newProfile('alice');
  const other = await made(
    alice,
    input(pin, { preparedDirection: 'Written for this.' }),
  );
  assert.equal(other.configurationRevision, 1);
  assert.deepEqual(await revisions(other.storyId), [
    [1, 'Written for this.'],
    [2, 'Begin at dawn.'],
  ]);
  assert.deepEqual(
    await rows(
      'select current_configuration_revision as current, title from story where id = $1',
      [other.storyId],
    ),
    [{ current: 2, title: 'Begin at dawn.' }],
  );
  const same = await made(
    alice,
    input(pin, { preparedDirection: 'Begin at dawn.' }),
  );
  assert.deepEqual(await revisions(same.storyId), [[1, 'Begin at dawn.']]);
});

test('STY-82 STY-12 a named starter counts in the fingerprint, and what it holds is not compared', async () => {
  const pin = await newProfile('alice');
  const first = input(pin, {
    starter: 'lighthouse',
    preparedDirection: 'One.',
  });
  const story = await made(alice, first);
  const again = await made(alice, { ...first, preparedDirection: 'Two.' });
  assert.equal(again.storyId, story.storyId);
  assert.equal(again.replayed, true);
  const withoutText = await made(alice, {
    ...first,
    preparedDirection: undefined,
  });
  assert.equal(withoutText.replayed, true);
  for (const starter of ['harbour', undefined]) {
    assert.deepEqual(await createStory(db, alice, { ...first, starter }), {
      kind: 'operation-conflict',
    });
  }
});
