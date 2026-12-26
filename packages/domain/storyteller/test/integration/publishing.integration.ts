// Publishing built-in Storytellers and skills, and who may change what is published, on PostgreSQL.
// Requires DB_TEST_ADMIN_URL.
import assert from 'node:assert/strict';
import { afterEach, beforeEach, test, vi } from 'vitest';
import { eq, sql } from 'drizzle-orm';
import {
  builtinReleaseDigest,
  createStorytellerServices,
} from '../../src/index.js';
import { skillVersion } from '../../src/db/tables/index.js';
import { builtin } from '../fixtures/builtin-content.js';
import {
  loseCommitAcknowledgement,
  rollBackAtCommit,
} from '../fixtures/lost-commit-ack.js';
import { must } from '../fixtures/must.js';
import { memorySource, skillMd } from '../fixtures/skills/memory-source.js';
import { OPERATOR, StorytellerWorld } from '../fixtures/storyteller-world.js';

// Every case counts what the whole database holds: each has one of its own.
let world: StorytellerWorld;
beforeEach(async () => {
  world = await StorytellerWorld.open();
});
afterEach(async () => {
  await world.close();
});

const novelist = builtin('novelist');
const RELEASE_INSERT = 'insert into "storyteller_builtin_release"';

/** How many roots, revisions and releases there are. */
async function published() {
  const { rows } = await world.db.execute<Record<string, number>>(sql`select
    (select count(*)::int from storyteller_profile) as roots,
    (select count(*)::int from storyteller_profile_revision) as revisions,
    (select count(*)::int from storyteller_builtin_release) as releases`);
  return must(rows[0], 'row counts');
}
const ONCE = { roots: 1, revisions: 1, releases: 1 };

test('STL-23 STL-24 of two operators who publish one release at once one publishes and the other replays it', async () => {
  const publish = () =>
    world.services.builtins.publish(
      world.database.openDatabase('runtime').db,
      OPERATOR,
      novelist,
    );
  // The first is held at its last insert, its root written; the second then waits for that root.
  const holder = await world.database.openClient('owner');
  await holder.query('begin');
  await holder.query(
    'lock table storyteller_builtin_release in share row exclusive mode',
  );
  const first = publish();
  await world.database.waitUntilBlocked(1);
  const second = publish();
  await world.database.waitUntilBlocked(2);
  await holder.query('commit');
  assert.deepEqual(
    [(await first).status, (await second).status],
    ['published', 'replayed'],
  );
  assert.deepEqual(await published(), ONCE);
});

test('STL-26 STL-27 a release whose COMMIT was answered to nobody is unknown, is found by its key, sequence and digest, and replays', async () => {
  const publisher = world.database.openDatabase('runtime').db;
  const hook = loseCommitAcknowledgement(publisher, RELEASE_INSERT);
  const lost = await world.services.builtins.publish(
    publisher,
    OPERATOR,
    novelist,
  );
  assert.equal(lost.status, 'unknown', JSON.stringify(lost));
  assert.equal(
    lost.failure.operation === 'profile' && lost.failure.phase,
    'commit',
  );
  const pid = hook.killedPid();
  assert.ok(pid, 'the release COMMIT was never intercepted');
  // The backend leaves only after it has handled what it was sent.
  await vi.waitFor(
    async () => {
      const { rowCount } = await world.database.admin.query(
        'select 1 from pg_stat_activity where pid = $1',
        [pid],
      );
      assert.equal(rowCount, 0, 'killed backend is still running');
    },
    { timeout: 5000, interval: 10 },
  );

  const found = await world.services.builtins.readRelease(
    world.db,
    'novelist',
    1,
  );
  assert.equal(found?.manifestDigest, builtinReleaseDigest(novelist.manifest));
  const retry = await world.services.builtins.publish(
    world.db,
    OPERATOR,
    novelist,
  );
  assert.ok(retry.status === 'replayed');
  assert.equal(retry.revisionId, found.revisionId);
  assert.deepEqual(await published(), ONCE);
});

test('STL-26 a COMMIT the server answers with ROLLBACK is reported as not published, and nothing is', async () => {
  const publisher = world.database.openDatabase('runtime').db;
  rollBackAtCommit(publisher, RELEASE_INSERT);
  assert.deepEqual(
    await world.services.builtins.publish(publisher, OPERATOR, novelist),
    {
      status: 'not-published',
      failure: { operation: 'profile', phase: 'rolled-back' },
    },
  );
  assert.deepEqual(await published(), { roots: 0, revisions: 0, releases: 0 });
});

test('STL-30 STL-74 the same digest gives the same tree and bytes through PostgresBlobStore; only pinned versions are readable', async () => {
  const files = {
    'craft/SKILL.md': skillMd('craft'),
    'craft/references/a.md': '# A\nExact bytes: é 😀\n',
  };
  const prepared = await world.services.skills.prepare(
    memorySource(files),
    'craft',
  );
  assert.equal(prepared.status, 'prepared');
  const published = await world.services.skills.publish(
    world.db,
    memorySource(files),
    'craft',
  );
  assert.ok(
    published.status === 'published' &&
      published.digest === prepared.skill.digest,
  );
  const [row] = await world.db
    .select()
    .from(skillVersion)
    .where(eq(skillVersion.id, published.skillVersionId));
  assert.deepEqual(row?.tree, JSON.parse(JSON.stringify(prepared.skill.tree)));

  const other = await world.services.skills.publish(
    world.db,
    memorySource({ 'tone/SKILL.md': skillMd('tone') }),
    'tone',
  );
  assert.equal(other.status, 'published');

  const source = await world.services.pins.openSkills(world.db, [
    published.skillVersionId,
  ]);
  assert.equal(
    await source.readFile('/craft/references/a.md'),
    files['craft/references/a.md'],
  );
  assert.equal(
    await source.readFile('/craft/SKILL.md'),
    files['craft/SKILL.md'],
  );
  assert.equal(await source.exists('/tone/SKILL.md'), false);
  assert.deepEqual(
    (await source.readdir('/')).map((e) => e.name),
    ['craft'],
  );
  // A missing version is an integrity failure, never a silent subset.
  await assert.rejects(
    world.services.pins.openSkills(world.db, [
      published.skillVersionId,
      crypto.randomUUID(),
    ]),
    /missing/,
  );
  // The same bytes share one blob; the identical content republishes as the same version.
  const republished = await world.services.skills.publish(
    world.db,
    memorySource(files),
    'craft',
  );
  assert.ok(
    republished.status === 'published' &&
      republished.skillVersionId === published.skillVersionId,
  );
  const blobs = await world.db.execute<{ n: number }>(
    sql`select count(*)::int as n from skill_blob where hash = ${must(Object.values(prepared.skill.tree.entries)[0]).blobHash}`,
  );
  assert.equal(blobs.rows[0]?.n, 1);
});

test('STL-48 STL-49 a published built-in is answered from memory as the database holds it, a custom profile never', async () => {
  const { pins } = createStorytellerServices({ cacheBuiltins: true });
  const release = await world.services.builtins.publish(
    world.db,
    OPERATOR,
    novelist,
  );
  assert.ok(release.status === 'published');
  const { profileId, revisionId } = release;
  const custom = await world.newProfile('alice');
  const stored = await world.services.pins.readRevision(world.db, {
    profileId,
    revisionId,
  });
  await world.db.transaction(async (tx) => {
    await pins.readRevision(tx, { profileId, revisionId });
    await pins.readRevision(tx, custom);
  });
  const closed = world.database.openDatabase('runtime');
  await closed.close();

  assert.deepEqual(
    await pins.readRevision(closed.db, { profileId, revisionId }),
    stored,
  );
  await assert.rejects(pins.readRevision(closed.db, custom));
});

test('STL-32 the runtime login can neither change nor delete a revision, a skill or a release', async () => {
  const runtime = await world.database.openClient('runtime');
  const allowed: string[] = [];
  for (const [table, column] of [
    ['storyteller_profile_revision', 'body'],
    ['storyteller_profile_revision_skill', 'skill_version_id'],
    ['skill_version', 'name'],
    ['skill_blob', 'content'],
    ['storyteller_builtin_release', 'operator'],
  ] as const) {
    for (const statement of [
      `update ${table} set ${column} = ${column}`,
      `delete from ${table}`,
      `truncate ${table}`,
    ]) {
      await runtime.query(statement).then(
        () => allowed.push(statement),
        (error: unknown) => {
          assert.equal(Reflect.get(Object(error), 'code'), '42501', statement);
        },
      );
    }
  }
  assert.deepEqual(allowed, []);
});
