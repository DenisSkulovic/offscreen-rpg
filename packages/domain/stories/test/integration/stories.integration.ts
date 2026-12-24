import type { Actor } from '@offscreen/document-collections';
// Stories' commands against PostgreSQL. Requires DB_TEST_ADMIN_URL.
import assert from 'node:assert/strict';
import { afterAll, beforeAll, test } from 'vitest';
import { randomUUID } from 'node:crypto';
import type { Client } from 'pg';
import { createDocumentCollectionServices } from '@offscreen/document-collections';
import {
  type SkillPublishingService,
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
  ...args: Parameters<typeof storyServices.members.requireCurrentLocked>
) => storyServices.members.requireCurrentLocked(...args);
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
async function newProfile(owner: string, skillVersionIds: string[] = []) {
  const r = await createStorytellerServices().creation.create(db, {
    actorId: owner,
    requestKey: key(),
    content: { ...content(), skillVersionIds },
  });
  assert.equal(r.status, 'applied', JSON.stringify(r));
  if (!r.revisionId) {
    throw new Error('unreachable');
  }
  return { profileId: r.profileId, revisionId: r.revisionId };
}
async function newSource(owner = alice, title = 'Lore') {
  const r = await createDocumentCollectionServices().collections.create(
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
    title: 'A story',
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
    direction: 'Begin at dawn.',
    references: [],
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

test('STY-32 two identical creations at once converge on one story', async () => {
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

test('STY-32 of two different creations at once under one key one is an operation-conflict, and no collection is left over', async () => {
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
  const [a, b] = await inLine(
    'story',
    s.storyId,
    () => save(alice, s.storyId, 1, { direction: 'A' }),
    () => save(alice, s.storyId, 1, { direction: 'B' }),
  );
  assert.equal(a.kind, 'saved');
  assert.deepEqual(b, { kind: 'stale-revision', currentRevision: 2 });
  assert.equal((await captured(s.storyId)).direction, 'A');
});

test('STY-19 a source whose reader is removed at the same time is adopted before the removal, or not at all', async () => {
  const bob = { userId: 'bob' };
  const pin = await newProfile('alice');
  /** Alice's story, and Bob's collection that she may still read. */
  const readable = async () => {
    const story = await made(alice, input(pin));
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
    return {
      ...story,
      ...src,
      adopt: () => save(alice, story.storyId, 1, { references: [src] }),
      remove: () =>
        collections.revoke(db, bob, { ...member, operationId: randomUUID() }),
    };
  };

  const kept = await readable();
  const [saved, removedAfter] = await inLine(
    'document_collection',
    kept.collectionId,
    kept.adopt,
    kept.remove,
  );
  assert.deepEqual([saved.kind, removedAfter.kind], ['saved', 'grant-revoked']);
  assert.equal((await storyState(kept.storyId))?.refs, 1);

  const lost = await readable();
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
  assert.equal((await storyState(lost.storyId))?.refs, 0);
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

test('4 concurrent saves of one actor and key on two stories: one saved, one operation-conflict, the loser unchanged', async () => {
  const pin = await newProfile('alice');
  const one = await made(alice, input(pin));
  const two = await made(alice, input(pin));
  const src = await newSource(alice, 'Shared gate');
  const sharedKey = key();
  // Both saves adopt the same new source. Holding its root lock parks each one after its
  // receipt lookup and before its receipt insert, so the two receipt inserts truly overlap.
  const gate = await fx.openClient('owner');
  try {
    await gate.query('begin');
    await gate.query(
      'select 1 from document_collection where id = $1 for update',
      [src.collectionId],
    );
    const saves = Promise.all([
      save(alice, one.storyId, 1, {
        key: sharedKey,
        direction: 'One',
        references: [src],
      }),
      save(alice, two.storyId, 1, {
        key: sharedKey,
        direction: 'Two',
        references: [src],
      }),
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

test('STY-25 STY-42 STY-43 7 a share-locked participant check blocks removeMember until it commits; then a new check is refused', async () => {
  const pin = await newProfile('alice');
  const s = await made(alice, input(pin));
  await addMember(s.storyId, 'bob', [false, true, true]);
  let release!: () => void;
  const gate = new Promise<void>((r) => (release = r));
  let held!: () => void;
  const holding = new Promise<void>((r) => (held = r));
  const checker = db.transaction(async (tx) => {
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

test('7 changing or removing one member leaves every other member of this and other stories as they were', async () => {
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

test('7 a member who is no administrator does not make the last administrator removable', async () => {
  const s = await made(alice, input(await newProfile('alice')));
  await addMember(s.storyId, 'bob', [false, true, true]);
  assert.deepEqual(
    await removeMember(db, alice, { storyId: s.storyId, userId: 'alice' }),
    { kind: 'last-admin' },
  );
});

test('STY-8 STY-22 STY-23 a capture holds the Library, the configuration of its revision and nothing else that shapes the writing', async () => {
  const files: Record<string, string> = {
    'craft/SKILL.md':
      '---\nname: craft\ndescription: Craft guidance.\n---\nWrite with restraint.\n',
  };
  const source: Parameters<SkillPublishingService['publish']>[1] = {
    exists: (p: string) =>
      Promise.resolve(
        p in files || Object.keys(files).some((f) => f.startsWith(`${p}/`)),
      ),
    stat: (p: string) =>
      Promise.resolve({
        name: p.split('/').at(-1) ?? '',
        type: p in files ? 'file' : 'directory',
        size: 0,
        createdAt: new Date(0),
        modifiedAt: new Date(0),
      }),
    readFile: (p: string) => {
      const c = files[p];
      return c === undefined
        ? Promise.reject(new Error(`ENOENT ${p}`))
        : Promise.resolve(c);
    },
    readdir: (p: string) => {
      const names = new Map<string, 'file' | 'directory'>();
      for (const f of Object.keys(files)) {
        if (!f.startsWith(`${p}/`)) {
          continue;
        }
        const rest = f.slice(p.length + 1);
        names.set(
          must(rest.split('/')[0]),
          rest.includes('/') ? 'directory' : 'file',
        );
      }
      return Promise.resolve(
        [...names].map(([name, type]) => ({ name, type })),
      );
    },
    realpath: (p: string) => Promise.resolve(p),
  };
  const published = await createStorytellerServices().skills.publish(
    db,
    source,
    'craft',
  );
  assert.equal(published.status, 'published');
  const pin = await newProfile('alice', [published.skillVersionId]);
  const src = await newSource(alice, 'Atlas');
  const s = await made(alice, input(pin));
  for (let rev = 1; rev <= 3; rev++) {
    assert.equal(
      (
        await save(alice, s.storyId, rev, {
          direction: `d${String(rev)}`,
          references: rev >= 2 ? [src] : [],
        })
      ).kind,
      'saved',
    );
  }
  const capture = await db.transaction((tx) =>
    readCaptureForAdmission(tx, s.storyId),
  );
  assert.equal(capture.configurationRevision, 4);
  assert.equal(capture.direction, 'd3');
  assert.deepEqual(capture.profile.skillVersionIds, [published.skillVersionId]);
  assert.deepEqual(
    capture.references.map((r) => r.adoptionId),
    [`${src.collectionId}@0`],
  );
  assert.equal(must(capture.references[0]).alias, 'atlas');
  assert.deepEqual(Object.keys(capture).sort(), [
    'configurationRevision',
    'direction',
    'libraryId',
    'profile',
    'references',
    'storyId',
    'storytellerPrompt',
  ]);
  assert.deepEqual(Object.keys(capture.profile).sort(), [
    'profileId',
    'revision',
    'revisionId',
    'skillVersionIds',
  ]);
  const [row] = await rows(
    'select managed_collection_id from story where id = $1',
    [s.storyId],
  );
  assert.equal(capture.libraryId, must(row).managed_collection_id);
  // A newer profile revision does not reach the pinned configuration.
  const later = await createStorytellerServices().changes.save(db, {
    actorId: 'alice',
    profileId: pin.profileId,
    requestKey: key(),
    expectedRevisionId: pin.revisionId,
    content: content('Another body.'),
  });
  assert.ok(later.status === 'applied' && later.revisionId !== pin.revisionId);
  assert.equal((await captured(s.storyId)).profile.revisionId, pin.revisionId);
});

test('STY-14 b a caller rollback after a successful creation leaves no rows', async () => {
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

test('STY-14 c a late refusal throws and a caller that swallows it still commits nothing partial', async () => {
  const gone = await newSource();
  await retire(gone.collectionId);
  const pin = await newProfile('alice');
  const before = await counts();
  let thrown: unknown;
  await db.transaction(async (tx) => {
    try {
      await createStoryInTransaction(
        tx,
        alice,
        input(pin, { references: [gone] }),
      );
    } catch (e) {
      thrown = e;
    }
    // the caller continues and commits
  });
  assert.ok(thrown instanceof StoryCreationRefused);
  assert.deepEqual(thrown.outcome, {
    kind: 'not-available',
    subject: { kind: 'reference', position: 0 },
  });
  assert.deepEqual(await counts(), before);

  const bobProfile = await newProfile('bob');
  await createStorytellerServices().changes.setMember(db, {
    actorId: 'bob',
    profileId: bobProfile.profileId,
    requestKey: key(),
    targetUserId: 'alice',
    role: 'EDITOR',
  });
  thrown = undefined;
  await db.transaction(async (tx) => {
    try {
      await createStoryInTransaction(tx, alice, input(bobProfile));
    } catch (e) {
      thrown = e;
    }
  });
  assert.ok(thrown instanceof StoryCreationRefused);
  assert.deepEqual(thrown.outcome, {
    kind: 'copy-first',
  });
  assert.deepEqual(await counts(), before);
});

test('STY-46 e premise text round-trips exactly, including NUL, up to 24000 units', async () => {
  const pin = await newProfile('alice');
  const texts = [
    'quote " back\\slash \n newline \t tab   sep',
    'emoji \u{1F600} astral \u{10FFFF} done',
    'embedded \0 NUL and \0\0 more',
    '\0'.repeat(24000),
    'x'.repeat(24000),
    '\u{1F600}'.repeat(12000),
    '',
  ];
  for (const direction of texts) {
    const s = await made(alice, input(pin, { direction }));
    const cap = await db.transaction((tx) =>
      readCaptureForAdmission(tx, s.storyId),
    );
    assert.equal(cap.direction, direction);
  }
  const s = await made(alice, input(pin));
  const r = await save(alice, s.storyId, 1, { direction: 'v\0 2' });
  assert.equal(r.kind, 'saved');
  assert.equal(
    (await db.transaction((tx) => readCaptureForAdmission(tx, s.storyId)))
      .direction,
    'v\0 2',
  );
});

const captured = (storyId: string, revision?: number) =>
  db.transaction((tx) => readCaptureForAdmission(tx, storyId, revision));

test('STY-9 STY-4 a storyteller prompt is kept exactly and its creation replays', async () => {
  const pin = await newProfile('alice');
  for (const storytellerPrompt of [
    '  Speak like a pirate.\n\t"Arr" \u{1F600}  ',
    '\u00e9'.repeat(4096),
  ]) {
    const i = input(pin, { storytellerPrompt });
    const s = await made(alice, i);
    assert.equal(
      (await captured(s.storyId)).storytellerPrompt,
      storytellerPrompt,
    );
    assert.deepEqual(await createStory(db, alice, i), { ...s, replayed: true });
  }
  const none = await made(alice, input(pin));
  assert.equal((await captured(none.storyId)).storytellerPrompt, null);
});
