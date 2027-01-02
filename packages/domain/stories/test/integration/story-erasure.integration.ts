// The erasure of a story's words against PostgreSQL. Requires DB_TEST_ADMIN_URL.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import type { Client } from 'pg';
import { afterAll, beforeAll, test } from 'vitest';
import { createDocumentCollectionServices } from '@offscreen/document-collections';
import { createStorytellerServices } from '@offscreen/storyteller';
import type { Db, Tx } from '@offscreen/db';
import {
  createTestDatabase,
  type TestDatabase,
} from '@offscreen/db/test-database';
import { createStoryServices } from '../../src/index.js';
import { must } from '../fixtures/must.js';

const services = createStoryServices();
const alice = { userId: 'alice' };

let fx: TestDatabase;
let db: Db;
let admin: Client;
let runtime: Client;

beforeAll(async () => {
  fx = await createTestDatabase();
  db = fx.db;
  admin = await fx.openClient('owner');
  runtime = await fx.openClient('runtime');
});
afterAll(async () => {
  // `before` may have failed: then there is nothing to close.
  const made: { fx?: TestDatabase } = { fx };
  await made.fx?.close();
});

const erase = (tx: Tx, storyId: string) =>
  services.erasure.eraseScope(tx, storyId);
const erased = (storyId: string) => db.transaction((tx) => erase(tx, storyId));

async function newProfile() {
  const made = await createStorytellerServices().creation.create(db, {
    actorId: alice.userId,
    requestKey: randomUUID(),
    content: {
      name: 'Dry wit',
      description: 'A test profile',
      body: 'Narrate plainly.',
      presentation: {},
      skillVersionIds: [],
    },
  });
  assert.ok(made.status === 'applied' && made.revisionId, JSON.stringify(made));
  return { profileId: made.profileId, revisionId: made.revisionId };
}

async function newCollection(title: string) {
  const made =
    await createDocumentCollectionServices().collections.createCollection(
      db,
      alice,
      { operationId: randomUUID(), title },
    );
  assert.equal(made.kind, 'created');
  return made.collectionId;
}

/** A story with a word of its own in every text that Stories keeps, in three revisions. */
async function wordy() {
  const collections = [
    await newCollection('Quetzal atlas'),
    await newCollection('Quetzal atlas'),
  ];
  const creation = {
    operationId: randomUUID(),
    profile: await newProfile(),
    direction: 'A quetzal wakes.',
    storytellerPrompt: 'Speak of the quetzal.',
    references: collections,
  };
  const created = await services.creation.create(db, alice, creation);
  assert.equal(created.kind, 'created', JSON.stringify(created));
  const { storyId } = created;
  await db.transaction(async (tx) => {
    await services.stories.lockRoot(tx, storyId);
    const changed = await services.configurations.changeDirection(tx, {
      storyId,
      expectedRevision: 1,
      direction: 'The quetzal sleeps.',
    });
    assert.equal(changed.kind, 'saved', JSON.stringify(changed));
  });
  const save = { storyId, expectedRevision: 2, key: randomUUID() };
  const saved = await services.configurations.save(db, alice, save);
  assert.equal(saved.kind, 'saved', JSON.stringify(saved));
  return { storyId, creation, save, collections };
}

/** Every row that Stories holds of one story, whole. */
async function stored(storyId: string): Promise<string[]> {
  const found = await admin.query<{ whole: string }>(
    `select r::text as whole from story r where id = $1
     union all select r::text from story_member r where story_id = $1
     union all select r::text from story_configuration r where story_id = $1
     union all select r::text from story_configuration_reference r where story_id = $1
     union all select r::text from story_receipt r where story_id = $1
     order by 1`,
    [storyId],
  );
  return found.rows.map(({ whole }) => whole);
}
const words = async (storyId: string) =>
  (await stored(storyId)).filter((row) => /quetzal/i.test(row));

async function adoptionsOf(storyId: string) {
  const found = await admin.query<{ collection_id: string }>(
    'select collection_id from collection_adoption where adopter_id = $1 order by 1',
    [storyId],
  );
  return found.rows.map((row) => row.collection_id);
}

/** What Document Collections still holds of one collection: its root and its editions. */
async function keptOf(collectionId: string): Promise<number> {
  const found = await admin.query<{ rows: number }>(
    `select ((select count(*) from document_collection where id = $1)
           + (select count(*) from collection_edition where collection_id = $1))::int as rows`,
    [collectionId],
  );
  return must(found.rows[0]).rows;
}

const eraseCollection = (collectionId: string) =>
  createDocumentCollectionServices().erasure.eraseCollection(db, collectionId);

/** A story that takes in the given collections. */
async function storyOf(references: string[]): Promise<string> {
  const created = await services.creation.create(db, alice, {
    operationId: randomUUID(),
    profile: await newProfile(),
    direction: 'A quetzal wakes.',
    references,
  });
  assert.equal(created.kind, 'created', JSON.stringify(created));
  return created.storyId;
}

const capture = (storyId: string, revision?: number) =>
  db.transaction((tx) =>
    services.captures.readForAdmission(tx, storyId, revision),
  );

test('STY-49 STY-85 STY-97 after an erasure no column of a story holds a word of it, it holds no reference, and its identities stay', async () => {
  const story = await wordy();
  const other = await wordy();
  const rowsBefore = (await stored(story.storyId)).length;
  const otherBefore = await stored(other.storyId);
  const before = await capture(story.storyId);

  await erased(story.storyId);

  assert.deepEqual(await words(story.storyId), []);
  // Two references in each of three revisions.
  assert.equal((await stored(story.storyId)).length, rowsBefore - 6);
  assert.deepEqual(await adoptionsOf(story.storyId), []);
  for (const revision of [1, 2, 3]) {
    const after = await capture(story.storyId, revision);
    assert.equal(after.direction, '');
    assert.equal(after.storytellerPrompt, null);
    assert.deepEqual(after.references, []);
    assert.deepEqual(after.profile, before.profile);
  }
  assert.deepEqual(await stored(other.storyId), otherBefore);
});

test('STY-86 STY-90 an erased story stays its members’, reads as untitled and answers a repeated request as before', async () => {
  const story = await wordy();

  await erased(story.storyId);

  const { storyId } = story;
  assert.equal(await services.stories.readTitle(db, storyId), 'Untitled story');
  const listed = await services.stories.listForMember(db, alice, {});
  assert.ok(listed.kind === 'ok');
  assert.equal(
    listed.items.find((item) => item.storyId === storyId)?.title,
    'Untitled story',
  );
  assert.deepEqual(await services.creation.create(db, alice, story.creation), {
    kind: 'created',
    storyId,
    configurationRevision: 1,
    replayed: true,
  });
  assert.deepEqual(await services.configurations.save(db, alice, story.save), {
    kind: 'saved',
    storyId,
    configurationRevision: 3,
    replayed: true,
  });
  assert.deepEqual(await words(storyId), []);
});

const rename = (storyId: string) =>
  services.naming.rename(db, alice, {
    storyId,
    title: 'The quetzal returns',
    replaces: 'Untitled story',
  });
const saveAgain = (storyId: string) =>
  services.configurations.save(db, alice, {
    storyId,
    expectedRevision: 3,
    key: randomUUID(),
  });
const changePrompt = (storyId: string) =>
  db.transaction(async (tx) => {
    await services.stories.lockRoot(tx, storyId);
    return await services.configurations.changeDirection(tx, {
      storyId,
      expectedRevision: 3,
      direction: 'The quetzal returns.',
    });
  });

/** One change of each kind, each of which would store a word. */
const changes: ((storyId: string) => Promise<{ kind: string }>)[] = [
  rename,
  saveAgain,
  changePrompt,
];

test('STY-87 a rename, a new save and a changed Story Prompt of an erased story change nothing', async () => {
  const { storyId } = await wordy();
  await erased(storyId);
  const before = await stored(storyId);

  for (const change of changes) {
    assert.deepEqual(await change(storyId), { kind: 'not-available' });
  }

  assert.deepEqual(await stored(storyId), before);
});

/** Starts `write` while the erasure has not committed, and lets it commit once `write` waits. */
async function whileErasing<T>(storyId: string, write: () => Promise<T>) {
  const waiting: Promise<T>[] = [];
  await db.transaction(async (tx) => {
    await erase(tx, storyId);
    waiting.push(write());
    await fx.waitUntilBlocked(1);
  });
  return await must(waiting[0]);
}

test('STY-87 STY-41 a change that waits for the erasure puts no word back', async () => {
  for (const change of changes) {
    const { storyId } = await wordy();

    const answer = await whileErasing(storyId, () => change(storyId));

    assert.deepEqual(answer, { kind: 'not-available' });
    assert.deepEqual(await words(storyId), []);
  }
});

test('STY-49 STY-41 an erasure that waits for a change erases what the change wrote', async () => {
  const { storyId } = await wordy();
  const erasure: Promise<void>[] = [];

  await db.transaction(async (tx) => {
    await services.stories.lockRoot(tx, storyId);
    const changed = await services.configurations.changeDirection(tx, {
      storyId,
      expectedRevision: 3,
      direction: 'The quetzal returns.',
    });
    assert.equal(changed.kind, 'saved');
    erasure.push(erased(storyId));
    await fx.waitUntilBlocked(1);
  });
  await must(erasure[0]);

  assert.deepEqual(await words(storyId), []);
});

test('STY-88 an erasure that does not commit changes nothing, and one sent again succeeds', async () => {
  const { storyId } = await wordy();
  const before = await stored(storyId);
  const lost = new Error('no commit');

  await assert.rejects(
    db.transaction(async (tx) => {
      await erase(tx, storyId);
      throw lost;
    }),
    lost,
  );
  assert.deepEqual(await stored(storyId), before);

  await erased(storyId);
  const after = await stored(storyId);
  await erased(storyId);
  await erased(randomUUID());
  assert.deepEqual(await stored(storyId), after);
});

test('STY-97 a collection that only an erased story took in can be erased completely', async () => {
  const collection = await newCollection('Quetzal atlas');
  const storyId = await storyOf([collection]);

  await erased(storyId);

  assert.deepEqual(await eraseCollection(collection), { kind: 'erased' });
  assert.equal(await keptOf(collection), 0);
});

test('STY-97 an erasure removes what its collection’s owner erased before and only the story still held', async () => {
  const collection = await newCollection('Quetzal atlas');
  const storyId = await storyOf([collection]);
  await eraseCollection(collection);
  assert.notEqual(await keptOf(collection), 0);

  await erased(storyId);

  assert.equal(await keptOf(collection), 0);
});

test('STY-97 STY-88 erasing again finishes a story that an earlier release erased', async () => {
  const story = await wordy();
  // Marked, with its references and adoptions still held.
  await admin.query(
    `update story set title = ' ', erased_at = now() where id = $1`,
    [story.storyId],
  );

  await erased(story.storyId);

  assert.deepEqual((await capture(story.storyId)).references, []);
  assert.deepEqual(await adoptionsOf(story.storyId), []);
});

test('STY-98 an erasure that cannot give an adoption back erases nothing', async () => {
  const collection = await newCollection('Quetzal atlas');
  const storyId = await storyOf([collection]);
  const unrecorded = await storyOf([collection]);
  // A reference without a record: only the database still knows that somebody holds the edition.
  await admin.query('delete from collection_adoption where adopter_id = $1', [
    unrecorded,
  ]);
  await eraseCollection(collection);
  const before = await stored(storyId);

  await assert.rejects(erased(storyId), /in use/);

  assert.deepEqual(await stored(storyId), before);
  assert.deepEqual(await adoptionsOf(storyId), [collection]);
});

test('STY-98 STY-88 a caller that catches the refusal and commits keeps nothing of the erasure', async () => {
  const collection = await newCollection('Quetzal atlas');
  const storyId = await storyOf([collection]);
  const unrecorded = await storyOf([collection]);
  await admin.query('delete from collection_adoption where adopter_id = $1', [
    unrecorded,
  ]);
  await eraseCollection(collection);
  const before = await stored(storyId);

  const refusals: unknown[] = [];

  await db.transaction(async (tx) => {
    await erase(tx, storyId).catch((error: unknown) => refusals.push(error));
  });

  assert.deepEqual(await stored(storyId), before);
  assert.deepEqual(await adoptionsOf(storyId), [collection]);
  // The refusal names the collection that is still referred to.
  assert.match(String(refusals[0]), new RegExp(collection));
});

test('STY-99 of two erasures of stories with one collection, the second waits and nothing of it stays', async () => {
  const collection = await newCollection('Quetzal atlas');
  const first = await storyOf([collection]);
  const second = await storyOf([collection]);
  await eraseCollection(collection);
  const waiting: Promise<void>[] = [];

  await db.transaction(async (tx) => {
    await erase(tx, first);
    waiting.push(erased(second));
    await fx.waitUntilBlocked(1);
  });
  await must(waiting[0]);

  assert.equal(await keptOf(collection), 0);
});

/** The database's refusal by a guard, and by a missing grant. */
const GUARDED = { code: 'P0001' };
const NOT_GRANTED = { code: '42501' };
const CHECKED = { code: '23514' };

const emptyings = [
  `update story_configuration set direction = '""' where story_id = $1`,
  `update story_configuration set storyteller_prompt = null where story_id = $1`,
  `delete from story_configuration_reference where story_id = $1`,
];

const rewrites = [
  `update story_configuration set direction = '"Edited."' where story_id = $1`,
  `update story_configuration set storyteller_prompt = 'Edited.' where story_id = $1`,
];

const renaming = `update story_configuration_reference set alias = 'changed' where story_id = $1 and alias = 'quetzal-atlas'`;

test('STY-40 STY-89 the words of a story that is not erased cannot be emptied or rewritten, whatever role asks', async () => {
  const { storyId } = await wordy();
  const before = await stored(storyId);

  for (const client of [runtime, admin]) {
    for (const statement of [...emptyings, ...rewrites]) {
      await assert.rejects(client.query(statement, [storyId]), GUARDED);
    }
  }
  // The runtime login holds no grant for a name, and the guard refuses every other role.
  await assert.rejects(runtime.query(renaming, [storyId]), NOT_GRANTED);
  await assert.rejects(admin.query(renaming, [storyId]), GUARDED);

  assert.deepEqual(await stored(storyId), before);
});

test('STY-91 a story that keeps its title cannot be marked as erased, whatever role asks', async () => {
  const { storyId } = await wordy();
  const before = await stored(storyId);

  for (const client of [runtime, admin]) {
    await assert.rejects(
      client.query('update story set erased_at = now() where id = $1', [
        storyId,
      ]),
      CHECKED,
    );
  }

  assert.deepEqual(await stored(storyId), before);
});

test('STY-89 an erased story takes no word and no other change, whatever role asks', async () => {
  const { storyId } = await wordy();
  await erased(storyId);
  const before = await stored(storyId);

  for (const client of [runtime, admin]) {
    for (const statement of [
      `update story_configuration set direction = '"Back."' where story_id = $1`,
      `update story_configuration set storyteller_prompt = 'Back.' where story_id = $1`,
      `update story set title = 'Back' where id = $1`,
      `update story set erased_at = null where id = $1`,
      `update story set current_configuration_revision = 1 where id = $1`,
    ]) {
      await assert.rejects(client.query(statement, [storyId]), GUARDED);
    }
  }

  assert.deepEqual(await stored(storyId), before);
});

test('STY-40 STY-89 the runtime login may change no other column of a revision or a reference', async () => {
  const { storyId } = await wordy();

  for (const statement of [
    'update story_configuration set created_at = now() where story_id = $1',
    'update story_configuration set profile_id = profile_id where story_id = $1',
    'update story_configuration_reference set edition = edition where story_id = $1',
    'update story_configuration_reference set alias = alias where story_id = $1',
    'update story_receipt set key = key where story_id = $1',
  ]) {
    await assert.rejects(runtime.query(statement, [storyId]), NOT_GRANTED);
  }
});
