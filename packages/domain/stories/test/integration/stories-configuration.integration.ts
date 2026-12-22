// Native cases: what a configuration holds, replay identity and capture.
// Requires DB_TEST_ADMIN_URL (disposable PostgreSQL only); serial.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, test } from 'node:test';
import { Client } from 'pg';
import { createProfile, saveProfile } from '@offscreen/storyteller';
import type { Db } from '@offscreen/db';
import {
  createStory,
  createStoryInTransaction,
  readCaptureForAdmission,
  saveConfiguration,
} from '../../src/index.js';
import { intentDigest, requestIntent } from '../../src/stories/identity.js';
import { provision, type StoriesFixture } from '../fixtures/postgres.js';
import { must } from '../fixtures/must.js';

let fx: StoriesFixture;
let db: Db;
let admin: Client;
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

async function newProfile() {
  const r = await createProfile(db, {
    actorId: 'alice',
    requestKey: randomUUID(),
    content: {
      name: 'P',
      description: 'd',
      body: 'b',
      presentation: {},
      skillVersionIds: [],
    },
  });
  assert.ok(r.status === 'applied' && r.revisionId, JSON.stringify(r));
  return { profileId: r.profileId, revisionId: r.revisionId };
}
type Pin = Awaited<ReturnType<typeof newProfile>>;
const input = (pin: Pin, extra: Record<string, unknown> = {}) => ({
  operationId: randomUUID() as string,
  title: 'A story',
  profile: pin,
  direction: 'Begin.',
  references: [],
  ...extra,
});
const create = (i: unknown) =>
  db.transaction((tx) => createStoryInTransaction(tx, alice, i));
async function made(i: unknown) {
  const r = await create(i);
  assert.ok(r.kind === 'created', JSON.stringify(r));
  return r;
}
const saveInput = (
  storyId: string,
  expectedRevision: number,
  direction = 'Begin.',
) => ({
  storyId,
  expectedRevision,
  key: randomUUID() as string,
  direction,
  references: [],
});
const capture = (storyId: string) =>
  db.transaction((tx) => readCaptureForAdmission(tx, storyId));
async function counts() {
  const r = await admin.query<Record<string, number>>(
    `select (select count(*)::int from story) as stories,
            (select count(*)::int from story_configuration) as configurations,
            (select count(*)::int from story_receipt) as receipts,
            (select count(*)::int from document_collection) as collections`,
  );
  return must(r.rows[0]);
}

test('STY-8 a capture holds the configuration and nothing else that shapes the writing', async () => {
  const pin = await newProfile();
  const s = await made(input(pin));
  const saved = await saveConfiguration(db, alice, saveInput(s.storyId, 1));
  assert.equal(saved.kind, 'saved', JSON.stringify(saved));
  const c = await capture(s.storyId);
  assert.equal(c.configurationRevision, 2);
  assert.deepEqual(Object.keys(c).sort(), [
    'configurationRevision',
    'direction',
    'libraryId',
    'profile',
    'references',
    'storyId',
    'storytellerPrompt',
  ]);
  assert.deepEqual(Object.keys(c.profile).sort(), [
    'profileId',
    'revision',
    'revisionId',
    'skillVersionIds',
  ]);
  // A newer profile revision does not reach the pinned configuration.
  const later = await saveProfile(db, {
    actorId: 'alice',
    profileId: pin.profileId,
    requestKey: randomUUID(),
    expectedRevisionId: pin.revisionId,
    content: {
      name: 'P',
      description: 'd',
      body: 'another body',
      presentation: {},
      skillVersionIds: [],
    },
  });
  assert.ok(later.status === 'applied' && later.revisionId !== pin.revisionId);
  assert.equal((await capture(s.storyId)).profile.revisionId, pin.revisionId);
  const before = await counts();
  assert.equal(
    (await create(input(pin, { creativeSettings: {} }))).kind,
    'invalid-input',
  );
  assert.deepEqual(await counts(), before);
});

test('replay identity: concurrent identical creations make one story and another direction conflicts', async () => {
  const pin = await newProfile();
  const i = input(pin);
  const [a, b] = await Promise.all([create(i), create(i)]);
  assert.ok(a.kind === 'created' && b.kind === 'created');
  assert.equal(a.storyId, b.storyId);
  assert.deepEqual([a.replayed, b.replayed].sort(), [false, true]);
  const before = await counts();
  assert.deepEqual(await create({ ...i, direction: 'Elsewhere.' }), {
    kind: 'operation-conflict',
  });
  assert.deepEqual(await counts(), before);
});

test('replay identity: a version 1 receipt never replays', async () => {
  const pin = await newProfile();
  const s = await made(input(pin));
  const i = input(pin);
  const asV1 = (intent: string) => intent.replace(/"v":2}$/, '"v":1}');
  const record = async (action: string, key: string, intent: string) =>
    admin.query(
      `insert into story_receipt (actor_user_id, key, action, intent, digest, story_id, result_configuration_revision)
       values ('alice', $1, $2, $3, $4, $5, 1)`,
      [key, action, intent, intentDigest(intent), s.storyId],
    );
  const { operationId, ...rest } = i;
  await record(
    'create-story',
    operationId,
    asV1(requestIntent('create-story', alice, rest)),
  );
  assert.deepEqual(await createStory(db, alice, i), {
    kind: 'operation-conflict',
  });
  const save = saveInput(s.storyId, 1);
  const { key, ...saved } = save;
  await record(
    'save-configuration',
    key,
    asV1(
      requestIntent('save-configuration', alice, {
        ...saved,
        profilePin: null,
      }),
    ),
  );
  assert.deepEqual(await saveConfiguration(db, alice, save), {
    kind: 'operation-conflict',
  });
});

test('replay identity: a save replays its first result after later revisions; a changed direction conflicts', async () => {
  const pin = await newProfile();
  const s = await made(input(pin));
  const first = saveInput(s.storyId, 1);
  const one = await saveConfiguration(db, alice, first);
  assert.deepEqual(one, {
    kind: 'saved',
    storyId: s.storyId,
    configurationRevision: 2,
    replayed: false,
  });
  const two = await saveConfiguration(
    db,
    alice,
    saveInput(s.storyId, 2, 'On.'),
  );
  assert.equal(two.kind, 'saved');
  assert.deepEqual(await saveConfiguration(db, alice, first), {
    ...one,
    replayed: true,
  });
  const before = await counts();
  assert.deepEqual(
    await saveConfiguration(db, alice, { ...first, direction: 'Changed.' }),
    { kind: 'operation-conflict' },
  );
  assert.deepEqual(
    await saveConfiguration(db, { userId: 'mallory' }, saveInput(s.storyId, 3)),
    { kind: 'not-available' },
  );
  assert.deepEqual(await counts(), before);
});
