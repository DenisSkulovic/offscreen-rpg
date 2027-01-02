// An account's leaving its stories, against PostgreSQL. Requires DB_TEST_ADMIN_URL.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import type { Client } from 'pg';
import { afterAll, beforeAll, test } from 'vitest';
import { createStorytellerServices } from '@offscreen/storyteller';
import type { Db } from '@offscreen/db';
import {
  createTestDatabase,
  type TestDatabase,
} from '@offscreen/db/test-database';
import { createStoryServices } from '../../src/index.js';

const services = createStoryServices();
const alice = { userId: 'alice' };
const bob = { userId: 'bob' };

let fx: TestDatabase;
let db: Db;
let admin: Client;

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

const listOf = (userId: string) => services.members.listStoriesOf(db, userId);
const leave = async (storyId: string, userId: string) =>
  (await services.members.leaveShared(db, { storyId, userId })).kind;

/** A new story of alice alone. */
async function ofAlice() {
  const profile = await createStorytellerServices().creation.create(db, {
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
  assert.ok(profile.status === 'applied' && profile.revisionId);
  const created = await services.creation.create(db, alice, {
    operationId: randomUUID(),
    profile: {
      profileId: profile.profileId,
      revisionId: profile.revisionId,
    },
    direction: 'A quetzal wakes.',
    references: [],
  });
  assert.ok(created.kind === 'created', JSON.stringify(created));
  return created.storyId;
}

/** Nobody can be invited yet (STY-27), so the row is written as the owner. */
const join = (storyId: string, userId: string) =>
  admin.query(
    'insert into story_member (id, story_id, user_id, can_admin, can_read, can_play) values (gen_random_uuid(), $1, $2, false, true, true)',
    [storyId, userId],
  );

const membersOf = async (storyId: string) =>
  (
    await admin.query<{ user_id: string; can_admin: boolean }>(
      'select user_id, can_admin from story_member where story_id = $1 order by user_id',
      [storyId],
    )
  ).rows;

test('STY-67 a story with another member stays for them when its only administrator leaves, and nobody is made one', async () => {
  const storyId = await ofAlice();
  await join(storyId, 'bob');
  const read = () => services.stories.listForMember(db, bob, {});
  const before = await read();
  assert.equal(await leave(storyId, 'alice'), 'left');
  assert.deepEqual(await membersOf(storyId), [
    { user_id: 'bob', can_admin: false },
  ]);
  assert.deepEqual(await read(), before);
  assert.ok(!(await listOf('alice')).includes(storyId));
  assert.equal(await leave(storyId, 'alice'), 'left');
});

test('STY-92 STY-93 STY-94 a story of one member is answered sole and stays listed until it is erased', async () => {
  const storyId = await ofAlice();
  assert.equal(await leave(storyId, 'alice'), 'sole');
  assert.equal((await membersOf(storyId)).length, 1);
  assert.ok((await listOf('alice')).includes(storyId));
  await db.transaction((tx) => services.erasure.eraseScope(tx, storyId));
  assert.ok(!(await listOf('alice')).includes(storyId));
  assert.equal(await leave(storyId, 'alice'), 'left');
  assert.equal((await membersOf(storyId)).length, 1);
  assert.equal(await leave(randomUUID(), 'alice'), 'left');
});

test('STY-92 more memberships than a page come 50 at a time, unread and oldest first, and are worked off without another account’s', async () => {
  // The seeded stories have no Library, so triggers are off, which only the server's admin may do.
  await fx.admin.query(`
    SET session_replication_role = replica;
    INSERT INTO story (id, title, lifecycle, managed_collection_id, current_configuration_revision)
    SELECT gen_random_uuid(), 'Seeded', 'active', gen_random_uuid(), 1
    FROM generate_series(1, 60);
    -- Each row is older than the one before it, and half may not be read: the reverse of the list.
    INSERT INTO story_member (id, story_id, user_id, can_admin, can_read, can_play, created_at)
    SELECT gen_random_uuid(), id, member, false, number <= 30, true,
      timestamptz '2026-01-01' - (number / 3) * interval '1 second'
    FROM (SELECT id, row_number() OVER () AS number FROM story WHERE title = 'Seeded') AS seeded,
      (VALUES ('carol'), ('dave')) AS both_of (member)
    ORDER BY number;
    INSERT INTO story_member (id, story_id, user_id, can_admin, can_read, can_play)
    SELECT gen_random_uuid(), id, 'erin', true, true, true
    FROM story WHERE title = 'Seeded' LIMIT 1;
    SET session_replication_role = origin;
  `);
  const first = await listOf('carol');
  const ordered = await admin.query<{ story_id: string }>(
    "select story_id from story_member where user_id = 'carol' order by can_read, created_at, story_id limit 50",
  );
  assert.equal(first.length, 50);
  assert.deepEqual(
    first,
    ordered.rows.map((row) => row.story_id),
  );
  const left = new Set<string>();
  for (let page = first; page.length > 0; page = await listOf('carol')) {
    for (const storyId of page) {
      assert.equal(await leave(storyId, 'carol'), 'left');
      left.add(storyId);
    }
  }
  assert.equal(left.size, 60);
  assert.equal((await listOf('dave')).length, 50);
});

test('STY-95 of two members who leave at once, one leaves and the other is the only one', async () => {
  const storyId = await ofAlice();
  await join(storyId, 'bob');
  // A third connection holds the story until both are seen waiting for it.
  const holder = await fx.openClient('owner');
  try {
    await holder.query('begin');
    await holder.query('select 1 from story where id = $1 for update', [
      storyId,
    ]);
    const both = Promise.all([leave(storyId, 'alice'), leave(storyId, 'bob')]);
    await fx.waitUntilBlocked(2);
    await holder.query('commit');
    assert.deepEqual((await both).sort(), ['left', 'sole']);
  } finally {
    await holder.end();
  }
  assert.equal((await membersOf(storyId)).length, 1);
});
