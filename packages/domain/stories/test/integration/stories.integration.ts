import type { Actor } from '@offscreen/document-collections';
// WVW-04 T03 native suite. Requires DB_TEST_ADMIN_URL (disposable PostgreSQL only); serial.
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { randomUUID } from 'node:crypto';
import { setTimeout as sleep } from 'node:timers/promises';
import { Client } from 'pg';
import { createDocumentCollectionServices } from '@offscreen/document-collections';
import {
  type SkillPublishingService,
  type ProfileContent,
  createStorytellerServices,
} from '@offscreen/storyteller';
import type { Db } from '@offscreen/db';
import {
  AuthorityDenied,
  StoryCreationRefused,
  createStoryServices,
} from '../../src/index.js';
import { provision, type StoriesFixture } from '../fixtures/postgres.js';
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

let fx: StoriesFixture;
let db: Db;
let admin: Client;
let n = 0;
const key = () =>
  `key-${String(++n)}-${Math.random().toString(16).slice(2, 8)}`;
const alice = { userId: 'alice' };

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
async function bounded<T>(p: Promise<T>, ms = 15000): Promise<T> {
  return Promise.race([
    p,
    sleep(ms, undefined, { ref: false }).then(() => {
      throw new Error(`timed out after ${String(ms)} ms (deadlock?)`);
    }),
  ]);
}

test('STY-32 2 two concurrent identical creations converge on one story', async () => {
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

test('STY-32 STY-41 4 saveConfiguration CAS race: one winner, one stale-revision', async () => {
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
        : createDocumentCollectionServices()
            .collections.revoke(db, alice, {
              collectionId: src.collectionId,
              operationId: randomUUID(),
              userId: 'alice',
            })
            .then((r) => r.kind);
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
