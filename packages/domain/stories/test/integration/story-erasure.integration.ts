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

const capture = (storyId: string, revision?: number) =>
  db.transaction((tx) =>
    services.captures.readForAdmission(tx, storyId, revision),
  );

test('STY-49 STY-85 after an erasure no column of a story holds a word of it, and its identities stay', async () => {
  const story = await wordy();
  const other = await wordy();
  const rowsBefore = (await stored(story.storyId)).length;
  const otherBefore = await stored(other.storyId);
  const before = await capture(story.storyId);

  await erased(story.storyId);

  assert.deepEqual(await words(story.storyId), []);
  assert.equal((await stored(story.storyId)).length, rowsBefore);
  for (const revision of [1, 2, 3]) {
    const after = await capture(story.storyId, revision);
    assert.equal(after.direction, '');
    assert.equal(after.storytellerPrompt, null);
    assert.deepEqual(
      after.references.map(({ alias }) => alias).sort(),
      story.collections.map((id) => `erased--${id}`).sort(),
    );
    assert.deepEqual(after.profile, before.profile);
    assert.deepEqual(
      after.references.map(({ adoptionId }) => adoptionId).sort(),
      before.references.map(({ adoptionId }) => adoptionId).sort(),
    );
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

/** The database's refusal by a guard, and by a missing grant. */
const GUARDED = { code: 'P0001' };
const NOT_GRANTED = { code: '42501' };
const CHECKED = { code: '23514' };

const emptyings = [
  `update story_configuration set direction = '""' where story_id = $1`,
  `update story_configuration set storyteller_prompt = null where story_id = $1`,
  `update story_configuration_reference set alias = 'erased--' || collection_id where story_id = $1`,
];

const rewrites = [
  `update story_configuration set direction = '"Edited."' where story_id = $1`,
  `update story_configuration set storyteller_prompt = 'Edited.' where story_id = $1`,
  `update story_configuration_reference set alias = 'changed' where story_id = $1 and alias = 'quetzal-atlas'`,
];

test('STY-40 STY-89 the words of a story that is not erased cannot be emptied or rewritten, whatever role asks', async () => {
  const { storyId } = await wordy();
  const before = await stored(storyId);

  for (const client of [runtime, admin]) {
    for (const statement of [...emptyings, ...rewrites]) {
      await assert.rejects(client.query(statement, [storyId]), GUARDED);
    }
  }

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
      `update story_configuration_reference set alias = 'back-' || left(collection_id::text, 30) where story_id = $1`,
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
    'update story_receipt set key = key where story_id = $1',
  ]) {
    await assert.rejects(runtime.query(statement, [storyId]), NOT_GRANTED);
  }
});
