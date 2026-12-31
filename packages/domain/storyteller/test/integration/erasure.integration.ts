// The erasure of what a deleted account leaves, on PostgreSQL. Requires DB_TEST_ADMIN_URL.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, test } from 'vitest';
import type { ProfilePin } from '../../src/index.js';
import { builtin } from '../fixtures/builtin-content.js';
import { content, StorytellerWorld } from '../fixtures/storyteller-world.js';

let world: StorytellerWorld;
beforeAll(async () => {
  world = await StorytellerWorld.open();
});
afterAll(async () => {
  await world.close();
});

const erase = (userId: string) =>
  world.services.erasure.eraseAccount(world.db, { userId });

/** A profile of `owner` with a revision for each word, oldest first. */
async function newHistory(
  owner: string,
  words: readonly [string, ...string[]],
  skillVersionIds: string[] = [],
): Promise<ProfilePin[]> {
  const [first, ...later] = words;
  let head = await world.newProfile(owner, content(first, skillVersionIds));
  const pins = [head];
  for (const word of later) {
    head = await world.saveOver(owner, head, content(word, skillVersionIds));
    pins.push(head);
  }
  return pins;
}

/** A story's configuration that keeps this version; its story is not this package's to make. */
async function useInStory({ profileId, revisionId }: ProfilePin) {
  const { admin } = world.database;
  // Leaves out the key to the story alone: the key to the version is checked on its delete.
  await admin.query('set session_replication_role = replica');
  try {
    await admin.query(
      `insert into story_configuration (story_id, revision, profile_id, profile_revision_id, direction)
       values ($1, 1, $2, $3, '"Go on."')`,
      [randomUUID(), profileId, revisionId],
    );
  } finally {
    await admin.query('reset session_replication_role');
  }
}

const TABLES = [
  'storyteller_profile',
  'storyteller_profile_member',
  'storyteller_profile_revision',
  'storyteller_profile_revision_skill',
  'storyteller_profile_receipt',
  'storyteller_builtin_release',
] as const;

/** Every row of every table of the package, as text. */
async function readEveryRow(): Promise<string[]> {
  const rows: string[] = [];
  for (const table of TABLES) {
    const read = await world.database.admin.query<{ row: string }>(
      `select held::text as row from ${table} as held order by 1`,
    );
    rows.push(...read.rows.map(({ row }) => `${table} ${row}`));
  }
  return rows;
}

const rowsNaming = async (text: string) =>
  (await readEveryRow()).filter((row) => row.includes(text));

async function readRevisionNumbers({ profileId }: ProfilePin) {
  const read = await world.database.admin.query<{ revision: number }>(
    'select revision from storyteller_profile_revision where profile_id = $1 order by 1',
    [profileId],
  );
  return read.rows.map(({ revision }) => revision);
}

async function readMembers({ profileId }: ProfilePin) {
  const read = await world.database.admin.query<{
    user_id: string;
    role: string;
  }>(
    'select user_id, role from storyteller_profile_member where profile_id = $1 order by 1',
    [profileId],
  );
  return read.rows.map(({ user_id, role }) => `${user_id} ${role}`);
}

test('STL-81 STL-104 of a private profile with three versions and skills, no row and no word is left', async () => {
  const skill = await world.newSkill('erasure-alpha');
  const [first] = await newHistory(
    'gone-private',
    ['Zebra one.', 'Zebra two.', 'Zebra three.'],
    [skill],
  );
  assert.ok(first);
  await world.archive('gone-private', first);

  await erase('gone-private');

  assert.deepEqual(
    [
      await rowsNaming('gone-private'),
      await rowsNaming(first.profileId),
      await rowsNaming('Zebra'),
    ],
    [[], [], []],
  );
});

test('STL-103 a shared profile reads as before, also an archived one, and nobody becomes its Owner', async () => {
  const [, head] = await newHistory('gone-shared', ['One.', 'Two.']);
  assert.ok(head);
  await world.share('gone-shared', head, 'stays-editor', 'EDITOR');
  await world.share('gone-shared', head, 'stays-reader', 'READER');
  const [archived] = await newHistory('gone-shared', ['Kept.']);
  assert.ok(archived);
  await world.share('gone-shared', archived, 'stays-owner', 'OWNER');
  await world.archive('gone-shared', archived);
  const read = () =>
    Promise.all([
      world.services.reading.listHistory(
        world.db,
        'stays-editor',
        head.profileId,
      ),
      world.services.reading.listHistory(
        world.db,
        'stays-owner',
        archived.profileId,
      ),
    ]);
  const before = await read();

  await erase('gone-shared');

  assert.deepEqual(await read(), before);
  assert.deepEqual(await readMembers(head), [
    'stays-editor EDITOR',
    'stays-reader READER',
  ]);
  assert.deepEqual(await readMembers(archived), ['stays-owner OWNER']);
});

test('STL-81 the membership of an Editor or Reader in somebody else’s profile goes, and nothing else of it', async () => {
  const [pin] = await newHistory('stays-host', ['One.', 'Two.']);
  assert.ok(pin);
  await world.share('stays-host', pin, 'gone-guest', 'EDITOR');
  const [other] = await newHistory('stays-host', ['Other.']);
  assert.ok(other);
  await world.share('stays-host', other, 'gone-guest', 'READER');

  await erase('gone-guest');

  assert.deepEqual(await readMembers(pin), ['stays-host OWNER']);
  assert.deepEqual(await readMembers(other), ['stays-host OWNER']);
  assert.deepEqual(await readRevisionNumbers(pin), [1, 2]);
});

test('STL-81 of a public profile the current version alone stays, and another can still copy it', async () => {
  const [, , head] = await newHistory('gone-public', [
    'Old one.',
    'Old two.',
    'Current.',
  ]);
  assert.ok(head);
  await world.makePublic('gone-public', head);

  await erase('gone-public');

  assert.deepEqual(await readRevisionNumbers(head), [3]);
  assert.deepEqual(await readMembers(head), []);
  const copy = await world.services.creation.clone(world.db, {
    actorId: 'stays-copier',
    requestKey: randomUUID(),
    sourceProfileId: head.profileId,
    sourceRevisionId: head.revisionId,
  });
  assert.equal(copy.status, 'applied');
});

test('STL-81 a public profile that is archived goes whole', async () => {
  const [, head] = await newHistory('gone-retired', ['One.', 'Two.']);
  assert.ok(head);
  await world.makePublic('gone-retired', head);
  await world.archive('gone-retired', head);

  await erase('gone-retired');

  assert.deepEqual(await rowsNaming(head.profileId), []);
});

test('STL-103 a version that a story uses stays and is read for it, and the others go', async () => {
  const skill = await world.newSkill('erasure-beta');
  const [first, used, last] = await newHistory(
    'gone-used',
    ['First.', 'Used.', 'Last.'],
    [skill],
  );
  assert.ok(first && used && last);
  await useInStory(used);
  const read = () => world.services.pins.readRevision(world.db, used);
  const before = await read();

  await erase('gone-used');

  assert.deepEqual(await read(), before);
  assert.deepEqual(await readRevisionNumbers(used), [2]);
  assert.deepEqual(await readMembers(used), []);
  assert.deepEqual(
    [await rowsNaming(first.revisionId), await rowsNaming(last.revisionId)],
    [[], []],
  );
});

test('STL-103 a built-in and its release stay as they were, also when another account is erased', async () => {
  const release = await world.publish(builtin('novelist'));
  const before = await rowsNaming(release.profileId);

  await erase('gone-nothing');

  assert.deepEqual(await rowsNaming(release.profileId), before);
});

test('STL-105 an erasure that fails half way changes nothing, and sent again it succeeds, also twice', async () => {
  const [one] = await newHistory('gone-broken', ['One.', 'Two.']);
  const [three] = await newHistory('gone-broken', ['Three.', 'Four.']);
  const [shared] = await newHistory('gone-broken', ['Five.']);
  assert.ok(one && three && shared);
  await world.share('gone-broken', shared, 'stays-friend', 'READER');
  const before = await readEveryRow();
  // The second root to be deleted fails, after everything of the first one went.
  await world.database.admin.query(`
    create sequence erasure_fault;
    grant usage on sequence erasure_fault to public;
    create function erasure_fault() returns trigger language plpgsql as $$
    begin
      if nextval('erasure_fault') > 1 then raise exception 'a fault of this case'; end if;
      return old;
    end $$;
    create trigger erasure_fault before delete on storyteller_profile
      for each row execute function erasure_fault()`);
  try {
    await assert.rejects(erase('gone-broken'));
    assert.deepEqual(await readEveryRow(), before);
  } finally {
    await world.database.admin.query(`
      drop trigger erasure_fault on storyteller_profile;
      drop function erasure_fault;
      drop sequence erasure_fault`);
  }

  await erase('gone-broken');
  const after = await readEveryRow();
  await erase('gone-broken');

  assert.deepEqual(await readEveryRow(), after);
  assert.deepEqual(
    [await rowsNaming(one.profileId), await rowsNaming(three.profileId)],
    [[], []],
  );
  assert.deepEqual(await readMembers(shared), ['stays-friend READER']);
});

test('STL-81 of two accounts that share a profile and are erased at once, the second finds itself alone', async () => {
  const [pin] = await newHistory('gone-pair-a', ['Together.']);
  assert.ok(pin);
  await world.share('gone-pair-a', pin, 'gone-pair-b', 'OWNER');

  await world.inLine(
    pin,
    () => erase('gone-pair-a'),
    () => erase('gone-pair-b'),
  );

  assert.deepEqual(await rowsNaming(pin.profileId), []);
});

test('STL-106 the database refuses a delete of what belongs to a profile with members or to a built-in', async () => {
  const skill = await world.newSkill('erasure-gamma');
  const [owned] = await newHistory('stays-guarded', ['Guarded.'], [skill]);
  assert.ok(owned);
  const release = await world.publish(builtin('guarded'));
  const runtime = await world.database.openClient('runtime');
  const owner = await world.database.openClient('owner');
  const allowed: string[] = [];
  for (const statement of [
    `delete from storyteller_profile_receipt where result_profile_id = '${owned.profileId}'`,
    `delete from storyteller_profile_revision_skill where profile_revision_id = '${owned.revisionId}'`,
    `delete from storyteller_profile_revision where profile_id = '${owned.profileId}'`,
    `delete from storyteller_profile_revision where profile_id = '${release.profileId}'`,
  ]) {
    for (const client of [runtime, owner]) {
      await client.query(statement).then(
        () => allowed.push(statement),
        (error: unknown) => {
          assert.match(String(error), /without a member/, statement);
        },
      );
    }
  }
  assert.deepEqual(allowed, []);
});
