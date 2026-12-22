// WVW-04 T03 native suite. Requires DB_TEST_ADMIN_URL (disposable PostgreSQL only); serial.
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { randomUUID } from 'node:crypto';
import { setTimeout as sleep } from 'node:timers/promises';
import { sql } from 'drizzle-orm';
import { Client } from 'pg';
import {
  applyBatch,
  createCollection,
  revokeGrant,
  setGrantRole,
} from '@offscreen/document-collections';
import {
  createProfile,
  publishSkill,
  saveProfile,
  setProfileMember,
  type ProfileContent,
} from '@offscreen/storyteller';
import type { Db } from '@offscreen/db';
import {
  AuthorityDenied,
  StoryCreationRefused,
  createStory,
  createStoryInTransaction,
  readCaptureForAdmission,
  removeMember,
  requireCurrentParticipant,
  saveConfiguration,
  setCapabilities,
} from '../../src/index.js';
import { provision, type StoriesFixture } from '../fixtures/postgres.js';
import { must } from '../fixtures/must.js';

let fx: StoriesFixture;
let db: Db;
let admin: Client;
let n = 0;
const key = () =>
  `key-${String(++n)}-${Math.random().toString(16).slice(2, 8)}`;
const alice = { userId: 'alice' };
const bob = { userId: 'bob' };
const carol = { userId: 'carol' };

before(async () => {
  fx = await provision();
  db = fx.runtime;
  admin = new Client({ connectionString: fx.migratorUrl });
  await admin.connect();
});
after(async () => {
  // `before` may have failed part-way: whatever it did not assign is not there to close.
  const made: { admin?: Client; fx?: StoriesFixture } = { admin, fx };
  await made.admin?.end().catch(() => undefined);
  await made.fx?.cleanup();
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
  const r = await createProfile(db, {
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
  const r = await createCollection(db, owner, {
    operationId: randomUUID(),
    title,
  });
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
async function bounded<T>(p: Promise<T>, ms = 15000): Promise<T> {
  return Promise.race([
    p,
    sleep(ms, undefined, { ref: false }).then(() => {
      throw new Error(`timed out after ${String(ms)} ms (deadlock?)`);
    }),
  ]);
}

test('1 createStory is atomic: copy-first leaves no rows', async () => {
  const owner = await newProfile('bob');
  const shared = await setProfileMember(db, {
    actorId: 'bob',
    profileId: owner.profileId,
    requestKey: key(),
    targetUserId: 'alice',
    role: 'EDITOR',
  });
  assert.equal(shared.status, 'applied');
  const before = await counts();
  const r = await createStory(db, alice, input(owner));
  assert.equal(r.kind, 'copy-first');
  assert.deepEqual(await counts(), before);
});

test('1 createStory is atomic: non-adoptable and retired sources leave no rows', async () => {
  const pin = await newProfile('alice');
  const gone = await newSource();
  await retire(gone.collectionId);
  assert.deepEqual(
    await createStory(db, alice, input(pin, { references: [gone] })),
    { kind: 'not-available', subject: { kind: 'reference', position: 0 } },
  );
  const foreign = await newSource(bob); // alice holds no grant
  const before = await counts();
  assert.deepEqual(
    await createStory(db, alice, input(pin, { references: [foreign] })),
    { kind: 'not-available', subject: { kind: 'reference', position: 0 } },
  );
  assert.deepEqual(await counts(), before);
});

test('1 createStory is atomic: a fault at the receipt insert leaves no rows', async () => {
  const pin = await newProfile('alice');
  await admin.query(
    `create function stories_test_fault() returns trigger language plpgsql as $$ begin raise exception 'injected receipt fault'; end $$`,
  );
  await admin.query(
    'create trigger stories_test_fault before insert on story_receipt for each row execute function stories_test_fault()',
  );
  try {
    const before = await counts();
    await assert.rejects(
      createStory(db, alice, input(pin)),
      /injected|Failed query/,
    );
    assert.deepEqual(await counts(), before);
  } finally {
    await admin.query('drop trigger stories_test_fault on story_receipt');
    await admin.query('drop function stories_test_fault()');
  }
});

test('2 two concurrent identical creations converge on one story', async () => {
  const pin = await newProfile('alice');
  const i = input(pin);
  const before = await counts();
  const [a, b] = await bounded(
    Promise.all([createStory(db, alice, i), createStory(db, alice, i)]),
  );
  assert.ok(
    a.kind === 'created' && b.kind === 'created',
    JSON.stringify([a, b]),
  );
  assert.equal(a.storyId, b.storyId);
  assert.deepEqual([a.replayed, b.replayed].sort(), [false, true]);
  const after = await counts();
  assert.equal(after.story, before.story + 1);
  assert.equal(after.document_collection, before.document_collection + 1);
  assert.equal(after.story_member, before.story_member + 1);
  assert.equal(after.story_configuration, before.story_configuration + 1);
  assert.equal(after.story_receipt, before.story_receipt + 1);
});

test('2 a conflicting digest under the same actor and key is operation-conflict, sequential and concurrent, with no orphan collection', async () => {
  const pin = await newProfile('alice');
  const i = input(pin);
  await made(alice, i);
  const before = await counts();
  const r = await createStory(db, alice, { ...i, title: 'Other title' });
  assert.equal(r.kind, 'operation-conflict');
  assert.deepEqual(await counts(), before);

  const j = input(pin);
  const mid = await counts();
  const [x, y] = await bounded(
    Promise.all([
      createStory(db, alice, j),
      createStory(db, alice, { ...j, direction: 'Different.' }),
    ]),
  );
  assert.deepEqual([x.kind, y.kind].sort(), ['created', 'operation-conflict']);
  const after = await counts();
  assert.equal(after.document_collection, mid.document_collection + 1);
  assert.equal(after.story, mid.story + 1);
});

test('3 replay after the source was retired or revoked succeeds without re-adopting; a removed owner is not-available', async () => {
  const pin = await newProfile('bob');
  const src = await newSource(alice, 'Shared lore');
  assert.equal(
    (
      await setGrantRole(db, alice, {
        collectionId: src.collectionId,
        operationId: randomUUID(),
        userId: 'bob',
        role: 'reader',
      })
    ).kind,
    'grant-added',
  );
  const i = input(pin, { references: [src] });
  const first = await made(bob, i);
  const revoked = await revokeGrant(db, alice, {
    collectionId: src.collectionId,
    operationId: randomUUID(),
    userId: 'bob',
  });
  assert.notEqual(revoked.kind, 'invalid-input');
  await retire(src.collectionId);
  const replay = await createStory(db, bob, i);
  assert.deepEqual(replay, { ...first, replayed: true });

  await addMember(first.storyId, 'dana', [true, true, true]);
  assert.equal(
    (
      await removeMember(
        db,
        { userId: 'dana' },
        { storyId: first.storyId, userId: 'bob' },
      )
    ).kind,
    'removed',
  );
  assert.deepEqual(await createStory(db, bob, i), { kind: 'not-available' });
  // Authority precedes the intent comparison: a removed member never sees a conflict.
  assert.deepEqual(await createStory(db, bob, { ...i, title: 'Different' }), {
    kind: 'not-available',
  });
  assert.deepEqual(
    await saveConfiguration(db, bob, {
      storyId: first.storyId,
      expectedRevision: 1,
      key: key(),
      direction: 'x',
      references: [],
    }),
    { kind: 'not-available' },
  );
});

test('4 saveConfiguration CAS race: one winner, one stale-revision', async () => {
  const pin = await newProfile('alice');
  const s = await made(alice, input(pin));
  const [a, b] = await bounded(
    Promise.all([
      save(alice, s.storyId, 1, { direction: 'A' }),
      save(alice, s.storyId, 1, { direction: 'B' }),
    ]),
  );
  assert.deepEqual([a.kind, b.kind].sort(), ['saved', 'stale-revision']);
  const stale = [a, b].find((r) => r.kind === 'stale-revision');
  assert.deepEqual(stale, { kind: 'stale-revision', currentRevision: 2 });
});

test('4 adoption racing a source retire and revoke resolves cleanly without deadlock', async () => {
  const pin = await newProfile('alice');
  for (let round = 0; round < 4; round++) {
    const s = await made(alice, input(pin));
    const src = await newSource(alice, `Racy ${String(round)}`);
    const racer =
      round % 2 === 0
        ? retire(src.collectionId).then(() => 'retired')
        : revokeGrant(db, alice, {
            collectionId: src.collectionId,
            operationId: randomUUID(),
            userId: 'alice',
          }).then((r) => r.kind);
    const [saved] = await bounded(
      Promise.all([save(alice, s.storyId, 1, { references: [src] }), racer]),
    );
    assert.ok(
      saved.kind === 'saved' || saved.kind === 'not-available',
      JSON.stringify(saved),
    );
    const refs = await rows(
      'select 1 from story_configuration_reference where story_id = $1 and collection_id = $2',
      [s.storyId, src.collectionId],
    );
    assert.equal(refs.length, saved.kind === 'saved' ? 1 : 0);
  }
});

/** Polls until `n` lock requests in this database wait ungranted. */
async function waitForWaiters(n: number): Promise<void> {
  for (let k = 0; k < 200; k++) {
    const waiting = await rows(
      `select 1 from pg_locks where not granted and (database is null or database = (select oid from pg_database where datname = current_database()))`,
    );
    if (waiting.length >= n) {
      return;
    }
    await sleep(25);
  }
  throw new Error(`expected ${String(n)} waiting lock requests`);
}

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
  const gate = new Client({ connectionString: fx.migratorUrl });
  await gate.connect();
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
    await waitForWaiters(2);
    await gate.query('commit');
    const results = await bounded(saves);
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

test("4 a save whose second source is unavailable rolls back the first source's pin and index writes", async () => {
  const pin = await newProfile('alice');
  const s = await made(alice, input(pin));
  const sorted = [
    await newSource(alice, 'Pinned first'),
    await newSource(alice, 'Retired second'),
  ].sort((a, b) => (a.collectionId < b.collectionId ? -1 : 1));
  const first = must(sorted[0]);
  const second = must(sorted[1]);
  // Adoption admits references in collection-id order: `first` is pinned and indexed before
  // `second` is refused.
  const edit = await applyBatch(db, alice, {
    collectionId: first.collectionId,
    operationId: randomUUID(),
    baseEdition: first.edition,
    changes: [
      {
        kind: 'create',
        path: 'lore.md',
        title: 'Lore',
        mediaType: 'text/markdown',
        body: 'The river remembers every name.',
      },
    ],
  });
  assert.equal(edit.kind, 'committed', JSON.stringify(edit));
  const edition = edit.edition;
  await retire(second.collectionId);
  // The edit indexed its text; drop it so the edition is not yet indexed and adoption would
  // pin it `eager` and index it, as for an edition whose index was pruned.
  await admin.query(
    'delete from collection_search_text where collection_id = $1',
    [first.collectionId],
  );
  const indexWrites = async () =>
    (
      await rows<{ pins: number; texts: number; chunks: number }>(
        `select (select count(*)::int from collection_indexed_edition where collection_id = $1) as pins,
                (select count(*)::int from collection_search_text where collection_id = $1) as texts,
                (select count(*)::int from collection_search_chunk where collection_id = $1) as chunks`,
        [first.collectionId],
      )
    )[0];
  assert.deepEqual(await indexWrites(), { pins: 0, texts: 0, chunks: 0 });
  const before = await counts();

  const refused = await save(alice, s.storyId, 1, {
    references: [{ collectionId: first.collectionId, edition }, second],
  });

  assert.deepEqual(refused, { kind: 'not-available' });
  assert.deepEqual(await counts(), before);
  assert.deepEqual(await storyState(s.storyId), {
    pointer: 1,
    revision: 1,
    refs: 0,
  });
  assert.deepEqual(await indexWrites(), { pins: 0, texts: 0, chunks: 0 });
});

test('5 a carried-forward reference survives a source retire and keeps its alias; aliases suffix; at most four; revisions are immutable', async () => {
  const pin = await newProfile('alice');
  const sources = [];
  for (let k = 0; k < 4; k++) {
    sources.push(await newSource(alice, 'Lore'));
  }
  const five = [...sources, await newSource(alice, 'Lore')];
  assert.equal(
    (await createStory(db, alice, input(pin, { references: five }))).kind,
    'invalid-input',
  );
  const s = await made(alice, input(pin, { references: sources.slice(0, 3) }));
  const aliasOf = async (rev: number) =>
    (
      await rows(
        'select alias from story_configuration_reference where story_id = $1 and configuration_revision = $2 order by alias',
        [s.storyId, rev],
      )
    ).map((r) => r.alias);
  assert.deepEqual(await aliasOf(1), ['lore', 'lore-2', 'lore-3']);

  await retire(must(sources[0]).collectionId);
  const next = await save(alice, s.storyId, 1, {
    direction: 'Second.',
    references: sources.slice(0, 3),
  });
  assert.equal(next.kind, 'saved', JSON.stringify(next));
  assert.deepEqual(await aliasOf(2), ['lore', 'lore-2', 'lore-3']);
  // A new reference to the retired source is refused, a fourth fresh one is admitted.
  assert.equal(
    (
      await save(alice, s.storyId, 2, {
        references: [...sources.slice(0, 3), sources[3]],
      })
    ).kind,
    'saved',
  );
  assert.deepEqual(await aliasOf(3), ['lore', 'lore-2', 'lore-3', 'lore-4']);

  await assert.rejects(
    db.execute(
      sql.raw(
        `update story_configuration set direction = direction where story_id = '${s.storyId}'`,
      ),
    ),
  );
  assert.equal(
    (
      await rows(
        'select direction from story_configuration where story_id=$1 and revision=1',
        [s.storyId],
      )
    )[0]?.direction,
    JSON.stringify('Begin at dawn.'),
  );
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

test('7 requireCurrentParticipant refuses removed, non-playing and non-reading members', async () => {
  const pin = await newProfile('alice');
  const s = await made(alice, input(pin));
  await addMember(s.storyId, 'reader', [false, true, false]);
  await addMember(s.storyId, 'player', [false, false, true]);
  const check = (userId: string, capability: 'read' | 'play') =>
    db.transaction((tx) =>
      requireCurrentParticipant(tx, { storyId: s.storyId, userId, capability }),
    );
  await check('reader', 'read');
  await check('player', 'play');
  await assert.rejects(check('reader', 'play'), AuthorityDenied);
  await assert.rejects(check('player', 'read'), AuthorityDenied);
  await assert.rejects(
    check('stranger', 'read'),
    (e: Error) => e.name === 'AuthorityDenied',
  );
  assert.equal(
    (await removeMember(db, alice, { storyId: s.storyId, userId: 'reader' }))
      .kind,
    'removed',
  );
  await assert.rejects(check('reader', 'read'), AuthorityDenied);
});

test('7 a share-locked participant check blocks removeMember until it commits; then a new check is refused', async () => {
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
  let waiting = false;
  for (let k = 0; k < 100 && !waiting; k++) {
    waiting =
      (
        await rows(
          `select 1 from pg_locks where not granted and (database is null or database = (select oid from pg_database where datname = current_database()))`,
        )
      ).length > 0;
    if (!waiting) {
      await sleep(50);
    }
  }
  const wasRemoved = removed;
  release();
  assert.ok(
    waiting,
    'removeMember should wait on a lock held by the participant check',
  );
  assert.equal(wasRemoved, false);
  await bounded(checker);
  assert.equal((await bounded(removal)).kind, 'removed');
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

test('7 the last admin cannot be removed or demoted', async () => {
  const pin = await newProfile('alice');
  const s = await made(alice, input(pin));
  assert.deepEqual(
    await removeMember(db, alice, { storyId: s.storyId, userId: 'alice' }),
    { kind: 'last-admin' },
  );
  assert.deepEqual(
    await setCapabilities(db, alice, {
      storyId: s.storyId,
      userId: 'alice',
      canAdmin: false,
      canRead: true,
      canPlay: true,
    }),
    { kind: 'last-admin' },
  );
  await addMember(s.storyId, 'carol', [true, true, true]);
  assert.equal(
    (await removeMember(db, carol, { storyId: s.storyId, userId: 'alice' }))
      .kind,
    'removed',
  );
  assert.equal(
    (await removeMember(db, bob, { storyId: s.storyId, userId: 'carol' })).kind,
    'not-available',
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

test('8 readCaptureForAdmission returns skill ids and collection@edition after several saves', async () => {
  const files: Record<string, string> = {
    'craft/SKILL.md':
      '---\nname: craft\ndescription: Craft guidance.\n---\nWrite with restraint.\n',
  };
  const source: Parameters<typeof publishSkill>[1] = {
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
  const published = await publishSkill(db, source, 'craft');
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
});

test('8 the same key under another action is an independent operation', async () => {
  const pin = await newProfile('alice');
  const i = input(pin);
  const s = await made(alice, i);
  const sameKey = await saveConfiguration(db, alice, {
    storyId: s.storyId,
    expectedRevision: 1,
    key: i.operationId,
    direction: 'x',
    references: [],
  });
  assert.equal(sameKey.kind, 'saved', JSON.stringify(sameKey));
  assert.deepEqual(await createStory(db, alice, i), { ...s, replayed: true });
  const dup = await saveConfiguration(db, alice, {
    storyId: s.storyId,
    expectedRevision: 1,
    key: i.operationId,
    direction: 'x',
    references: [],
  });
  assert.deepEqual(dup, {
    kind: 'saved',
    storyId: s.storyId,
    configurationRevision: 2,
    replayed: true,
  });
  assert.equal(
    (
      await saveConfiguration(db, alice, {
        storyId: s.storyId,
        expectedRevision: 1,
        key: i.operationId,
        direction: 'changed',
        references: [],
      })
    ).kind,
    'operation-conflict',
  );
});

test('a createStoryInTransaction composes in a caller-owned transaction and commits with the caller work', async () => {
  const pin = await newProfile('alice');
  const before = await counts();
  const [a, b] = await db.transaction(async (tx) => [
    await createStoryInTransaction(tx, alice, input(pin)),
    await createStoryInTransaction(tx, alice, input(pin, { title: 'Second' })),
  ]);
  assert.ok(a.kind === 'created' && b.kind === 'created');
  const after = await counts();
  assert.equal(after.story, before.story + 2);
  assert.equal(after.document_collection, before.document_collection + 2);
  assert.equal(after.story_receipt, before.story_receipt + 2);
});

test('b a caller rollback after a successful creation leaves no rows', async () => {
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

test('c a late refusal throws and a caller that swallows it still commits nothing partial', async () => {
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
  await setProfileMember(db, {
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

test('e premise text round-trips exactly, including NUL; 24000 units pass and 24001 is refused', async () => {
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
  for (const direction of ['x'.repeat(24001), '\0'.repeat(24001), 'a\ud800b']) {
    assert.equal(
      (await createStory(db, alice, input(pin, { direction }))).kind,
      'invalid-input',
    );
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

test('STY-9 a storyteller prompt is kept exactly, and one outside the bound of a profile body creates nothing', async () => {
  const pin = await newProfile('alice');
  for (const storytellerPrompt of [
    '  Speak like a pirate.\n\t"Arr" \u{1F600}  ',
    '\u00e9'.repeat(4096),
  ]) {
    const s = await made(alice, input(pin, { storytellerPrompt }));
    assert.equal(
      (await captured(s.storyId)).storytellerPrompt,
      storytellerPrompt,
    );
  }
  const none = await made(alice, input(pin));
  assert.equal((await captured(none.storyId)).storytellerPrompt, null);

  const before = await counts();
  for (const storytellerPrompt of [
    '',
    ' \n\t ',
    'x'.repeat(8193),
    '\u{1F600}'.repeat(2049),
    'a\0b',
    'a\ud800b',
  ]) {
    const refused = await createStory(
      db,
      alice,
      input(pin, { storytellerPrompt }),
    );
    assert.equal(refused.kind, 'invalid-input', storytellerPrompt.slice(0, 8));
  }
  assert.deepEqual(await counts(), before);
});

test('STY-9 STY-4 the storyteller prompt is part of the creation intent', async () => {
  const pin = await newProfile('alice');
  const i = input(pin, { storytellerPrompt: 'Speak like a pirate.' });
  const first = await made(alice, i);
  assert.deepEqual(await createStory(db, alice, i), {
    ...first,
    replayed: true,
  });
  const { storytellerPrompt: _, ...without } = i;
  for (const other of [
    { ...i, storytellerPrompt: 'Speak like a parrot.' },
    without,
  ]) {
    assert.deepEqual(await createStory(db, alice, other), {
      kind: 'operation-conflict',
    });
  }
});

test('STY-10 a save carries the storyteller prompt while the profile is the same and drops it when another profile is chosen', async () => {
  const pin = await newProfile('alice');
  const s = await made(
    alice,
    input(pin, { storytellerPrompt: 'Speak like a pirate.' }),
  );
  assert.equal((await save(alice, s.storyId, 1)).kind, 'saved');
  assert.equal(
    (await captured(s.storyId)).storytellerPrompt,
    'Speak like a pirate.',
  );
  assert.equal(
    (await save(alice, s.storyId, 2, { profilePin: pin })).kind,
    'saved',
  );
  assert.equal(
    (await captured(s.storyId)).storytellerPrompt,
    'Speak like a pirate.',
  );
  // A newer revision of the same profile keeps the text.
  const revised = await saveProfile(db, {
    actorId: 'alice',
    profileId: pin.profileId,
    requestKey: key(),
    expectedRevisionId: pin.revisionId,
    content: content('Narrate differently.'),
  });
  assert.ok(revised.status === 'applied' && revised.revisionId);
  const newer = { ...pin, revisionId: revised.revisionId };
  assert.equal(
    (await save(alice, s.storyId, 3, { profilePin: newer })).kind,
    'saved',
  );
  const kept = await captured(s.storyId);
  assert.equal(kept.profile.revisionId, newer.revisionId);
  assert.equal(kept.storytellerPrompt, 'Speak like a pirate.');
  const other = await newProfile('alice');
  assert.equal(
    (await save(alice, s.storyId, 4, { profilePin: other })).kind,
    'saved',
  );
  assert.equal((await captured(s.storyId)).storytellerPrompt, null);
  // An admitted revision keeps its own text.
  assert.equal(
    (await captured(s.storyId, 1)).storytellerPrompt,
    'Speak like a pirate.',
  );
});

test('9 a repeat replays after the chosen profile moved on or a source gained an edition; other input under the key conflicts', async () => {
  const owner = await newProfile('alice');
  const src = await newSource(alice, 'Lore');
  const i = input(owner, { references: [src] });
  const first = await made(alice, i);
  // The profile's head moves: the pin named in the request is no longer its head.
  const saved = await saveProfile(db, {
    actorId: 'alice',
    profileId: owner.profileId,
    requestKey: key(),
    expectedRevisionId: owner.revisionId,
    content: content('Narrate differently.'),
  });
  assert.equal(saved.status, 'applied', JSON.stringify(saved));
  // The source gains an edition: its current edition is no longer the one stored.
  const batch = await applyBatch(db, alice, {
    collectionId: src.collectionId,
    operationId: randomUUID(),
    baseEdition: src.edition,
    changes: [
      {
        kind: 'create',
        path: 'lore.md',
        title: 'Lore',
        mediaType: 'text/markdown',
        body: 'The river remembers every name.',
      },
    ],
  });
  assert.equal(batch.kind, 'committed', JSON.stringify(batch));
  const before = await counts();
  assert.deepEqual(await createStory(db, alice, i), {
    ...first,
    replayed: true,
  });
  assert.deepEqual(await counts(), before);
  for (const other of [
    { title: 'Other title' },
    { direction: 'Elsewhere.' },
    { references: [] },
    { profile: await newProfile('alice') },
  ]) {
    assert.deepEqual(await createStory(db, alice, { ...i, ...other }), {
      kind: 'operation-conflict',
    });
  }
  assert.deepEqual(await counts(), before);
});

test('9 a removed member replays as not-available with no subject and no story, even for a changed request', async () => {
  const pin = await newProfile('alice');
  const i = input(pin);
  const first = await made(alice, i);
  await addMember(first.storyId, 'dana', [true, true, true]);
  await removeMember(
    db,
    { userId: 'dana' },
    { storyId: first.storyId, userId: 'alice' },
  );
  for (const request of [i, { ...i, title: 'Different' }]) {
    const r = await createStory(db, alice, request);
    assert.deepEqual(r, { kind: 'not-available' });
  }
});

test('9 the admission capture names the story Library', async () => {
  const pin = await newProfile('alice');
  const s = await made(alice, input(pin));
  const capture = await db.transaction((tx) =>
    readCaptureForAdmission(tx, s.storyId),
  );
  const [row] = await rows<{ managed_collection_id: string }>(
    'select managed_collection_id from story where id = $1',
    [s.storyId],
  );
  assert.equal(capture.libraryId, must(row).managed_collection_id);
});

test('9 a reference without an edition and an unavailable default are not-available with a subject', async () => {
  const pin = await newProfile('alice');
  const bare = '00000000-0000-4000-8000-0000000000aa';
  assert.deepEqual(
    await createStory(db, alice, { ...input(pin), references: [bare] }),
    { kind: 'not-available', subject: { kind: 'reference', position: 0 } },
  );
  assert.deepEqual(await createStory(db, alice, input('default')), {
    kind: 'not-available',
    subject: { kind: 'profile' },
  });
});
