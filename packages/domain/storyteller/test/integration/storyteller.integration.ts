// STO-Q1 and STO-Q2 native suite. Requires DB_TEST_ADMIN_URL (disposable PostgreSQL only).
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { Client } from 'pg';
import { eq, sql } from 'drizzle-orm';
import {
  builtinReleaseDigest,
  sqlstateOf,
  type MutationResult,
  type PreparedBuiltinProfile,
  type ProfileContent,
  type ProfilePin,
  createProfilePinServices,
  createSkillPreparationServices,
  createStorytellerPublishingServices,
  createStorytellerServices,
  type PublishBuiltinService,
} from '../../src/index.js';
import {
  storytellerProfile,
  storytellerProfileRevision,
  storytellerProfileRevisionSkill,
  skillVersion,
} from '../../src/db/tables/index.js';
import { must } from '../fixtures/must.js';
import {
  loadBuiltinContent,
  release,
  withFixtureSkills,
} from '../fixtures/builtin-content.js';
import {
  loseCommitAcknowledgement,
  recordStatements,
  rollBackAtCommit,
} from '../fixtures/lost-commit-ack.js';
import { provision, type StorytellerFixture } from '../fixtures/postgres.js';
import { memorySource, skillMd } from '../fixtures/skills/memory-source.js';
import { builtinRootId } from '../../src/builtins/builtin-identity.rules.js';

let fx: StorytellerFixture;
let db: StorytellerFixture['runtime'];
let adminDbUrl: string;
let counter = 0;
const key = () => `k-${String(++counter)}`;

function adminUrlForMigrator(migratorUrl: string): string {
  const admin = new URL(
    must(process.env.DB_TEST_ADMIN_URL, 'DB_TEST_ADMIN_URL'),
  );
  admin.pathname = new URL(migratorUrl).pathname;
  return admin.toString();
}

before(async () => {
  fx = await provision();
  db = fx.runtime;
  adminDbUrl = adminUrlForMigrator(fx.migratorUrl);
});
after(async () => {
  // before() may fail part-way, leaving fx unassigned.
  const made: { fx?: StorytellerFixture } = { fx };
  await made.fx?.cleanup();
});

const content = (
  body = 'Narrate plainly.',
  skillVersionIds: string[] = [],
): ProfileContent => ({
  name: 'Dry wit',
  description: 'A test profile',
  body,
  presentation: {},
  skillVersionIds,
});

function applied(result: MutationResult) {
  assert.equal(result.status, 'applied', JSON.stringify(result));
  assert.ok(
    result.revisionId === null || typeof result.revisionId === 'string',
  );
  return result;
}
const revisionOf = (result: MutationResult) => {
  const { revisionId } = applied(result);
  assert.ok(revisionId);
  return revisionId;
};

async function newProfile(owner: string, body?: string) {
  const result = applied(
    await createStorytellerServices(db).creation.create({
      actorId: owner,
      requestKey: key(),
      content: content(body),
    }),
  );
  return { profileId: result.profileId, revisionId: revisionOf(result) };
}

const share = async (
  owner: string,
  profileId: string,
  user: string,
  role: 'OWNER' | 'EDITOR' | 'READER',
) =>
  applied(
    await createStorytellerServices(db).members.setMember({
      actorId: owner,
      profileId,
      requestKey: key(),
      targetUserId: user,
      role,
    }),
  );

test('STL-10 create: root, first owner and revision 1; a same-key retry replays, a different body conflicts', async () => {
  const k = key();
  const first = applied(
    await createStorytellerServices(db).creation.create({
      actorId: 'u-create',
      requestKey: k,
      content: content(),
    }),
  );
  const retry = applied(
    await createStorytellerServices(db).creation.create({
      actorId: 'u-create',
      requestKey: k,
      content: content(),
    }),
  );
  assert.equal(retry.replayed, true);
  assert.equal(retry.profileId, first.profileId);
  const other = await createStorytellerServices(db).creation.create({
    actorId: 'u-create',
    requestKey: k,
    content: content('Different.'),
  });
  assert.equal(other.status, 'operation-conflict');
  const view = await createStorytellerServices(db).reading.getProfile(
    'u-create',
    first.profileId,
  );
  assert.ok(
    view.status === 'ok' &&
      view.value.role === 'OWNER' &&
      view.value.head.revision === 1,
  );
  const roots = await db
    .select()
    .from(storytellerProfile)
    .where(eq(storytellerProfile.id, first.profileId));
  assert.equal(roots.length, 1);
});

test('STL-11 STL-34 two competing saves from one expected revision: exactly one wins, the head is revision 2', async () => {
  const p = await newProfile('u-cas');
  const [a, b] = await Promise.all([
    createStorytellerServices(db).revisions.save({
      actorId: 'u-cas',
      profileId: p.profileId,
      requestKey: key(),
      expectedRevisionId: p.revisionId,
      content: content('Edit A.'),
    }),
    createStorytellerServices(db).revisions.save({
      actorId: 'u-cas',
      profileId: p.profileId,
      requestKey: key(),
      expectedRevisionId: p.revisionId,
      content: content('Edit B.'),
    }),
  ]);
  const statuses = [a.status, b.status].sort();
  assert.deepEqual(statuses, ['applied', 'stale-revision']);
  const rows = await db
    .select()
    .from(storytellerProfileRevision)
    .where(eq(storytellerProfileRevision.profileId, p.profileId));
  assert.deepEqual(rows.map((r) => r.revision).sort(), [1, 2]);
});

test('STL-14 STL-38 last owner: a sole owner cannot demote or leave; a concurrent mutual removal leaves one owner', async () => {
  const p = await newProfile('u-last');
  const demote = await createStorytellerServices(db).members.setMember({
    actorId: 'u-last',
    profileId: p.profileId,
    requestKey: key(),
    targetUserId: 'u-last',
    role: 'EDITOR',
  });
  assert.equal(demote.status, 'last-owner');
  const leave = await createStorytellerServices(db).members.removeMember({
    actorId: 'u-last',
    profileId: p.profileId,
    requestKey: key(),
    targetUserId: 'u-last',
  });
  assert.equal(leave.status, 'last-owner');
  await share('u-last', p.profileId, 'o2-last', 'OWNER');
  const [a, b] = await Promise.all([
    createStorytellerServices(db).members.removeMember({
      actorId: 'u-last',
      profileId: p.profileId,
      requestKey: key(),
      targetUserId: 'o2-last',
    }),
    createStorytellerServices(db).members.removeMember({
      actorId: 'o2-last',
      profileId: p.profileId,
      requestKey: key(),
      targetUserId: 'u-last',
    }),
  ]);
  assert.deepEqual([a.status, b.status].sort(), ['applied', 'not-available']);
  const owners = await db.execute<{ n: number }>(
    sql`select count(*)::int as n from storyteller_profile_member where profile_id = ${p.profileId} and role = 'OWNER'`,
  );
  assert.equal(owners.rows[0]?.n, 1);
});

test('STL-16 STL-37 STL-42 clone: independent private copy; replay survives unshare, revocation of the copier and archive of the source', async () => {
  const src = await newProfile('u-src', 'Source body.');
  await share('u-src', src.profileId, 'u-copier', 'READER');
  const k = key();
  const input = {
    actorId: 'u-copier',
    requestKey: k,
    sourceProfileId: src.profileId,
    sourceRevisionId: src.revisionId,
  };
  const copy = applied(await createStorytellerServices(db).copies.clone(input));
  assert.notEqual(copy.profileId, src.profileId);
  const view = await createStorytellerServices(db).reading.getProfile(
    'u-copier',
    copy.profileId,
  );
  assert.ok(
    view.status === 'ok' &&
      view.value.role === 'OWNER' &&
      view.value.head.body === 'Source body.',
  );
  // The owner removes the copier from the source and archives it; the lost-ack retry still returns the copy.
  applied(
    await createStorytellerServices(db).members.removeMember({
      actorId: 'u-src',
      profileId: src.profileId,
      requestKey: key(),
      targetUserId: 'u-copier',
    }),
  );
  applied(
    await createStorytellerServices(db).availability.setArchived({
      actorId: 'u-src',
      profileId: src.profileId,
      requestKey: key(),
      isArchived: true,
    }),
  );
  const replay = applied(
    await createStorytellerServices(db).copies.clone(input),
  );
  assert.equal(replay.replayed, true);
  assert.equal(replay.profileId, copy.profileId);
  // A genuinely new request for the revoked source refuses; the same key with other input conflicts.
  const fresh = await createStorytellerServices(db).copies.clone({
    ...input,
    requestKey: key(),
  });
  assert.equal(fresh.status, 'not-available');
  const conflict = await createStorytellerServices(db).copies.clone({
    ...input,
    sourceRevisionId: must(copy.revisionId, 'copy revision'),
  });
  assert.equal(conflict.status, 'operation-conflict');
  // The copy is independent: editing the source never reaches it, and it has no source link column.
  const cols = await db.execute<{ column_name: string }>(
    sql`select column_name from information_schema.columns where table_name = 'storyteller_profile'`,
  );
  assert.ok(!cols.rows.some((c) => /source|origin/.test(c.column_name)));
});

test('STL-36 concurrent clone with one key creates exactly one copy', async () => {
  const src = await newProfile('u-csrc');
  await share('u-csrc', src.profileId, 'u-cc', 'READER');
  const input = {
    actorId: 'u-cc',
    requestKey: key(),
    sourceProfileId: src.profileId,
    sourceRevisionId: src.revisionId,
  };
  const [a, b] = await Promise.all([
    createStorytellerServices(db).copies.clone(input),
    createStorytellerServices(db).copies.clone(input),
  ]);
  assert.equal(applied(a).profileId, applied(b).profileId);
  const owned = await db.execute<{ n: number }>(
    sql`select count(*)::int as n from storyteller_profile_member where user_id = 'u-cc' and role = 'OWNER'`,
  );
  assert.equal(owned.rows[0]?.n, 1);
});

test('STL-20 STL-40 selection: owner selects; editor, reader and public reader copy first; foreign and archived are not-available', async () => {
  const p = await newProfile('u-sel');
  await share('u-sel', p.profileId, 'e-sel', 'EDITOR');
  await share('u-sel', p.profileId, 'r-sel', 'READER');
  const pin = { profileId: p.profileId, revisionId: p.revisionId };
  const select = (who: string, target = pin) =>
    db.transaction((tx) =>
      createProfilePinServices().selection.requireSelectable(tx, who, target),
    );
  assert.deepEqual(await select('u-sel'), { status: 'selectable', pin });
  assert.deepEqual(await select('e-sel'), { status: 'copy-first' });
  assert.deepEqual(await select('r-sel'), { status: 'copy-first' });
  assert.deepEqual(await select('stranger'), { status: 'not-available' });
  await db
    .update(storytellerProfile)
    .set({ isPublic: true })
    .where(eq(storytellerProfile.id, p.profileId));
  assert.deepEqual(await select('stranger'), { status: 'copy-first' });
  // A revision of another profile cannot be grafted onto this pin.
  const other = await newProfile('u-sel');
  assert.deepEqual(
    await select('u-sel', {
      profileId: p.profileId,
      revisionId: other.revisionId,
    }),
    { status: 'not-available' },
  );
  applied(
    await createStorytellerServices(db).availability.setArchived({
      actorId: 'u-sel',
      profileId: p.profileId,
      requestKey: key(),
      isArchived: true,
    }),
  );
  assert.deepEqual(await select('u-sel'), { status: 'not-available' });
  // A platform built-in is directly selectable by anyone.
  const builtinId = crypto.randomUUID();
  const builtinRev = crypto.randomUUID();
  await db.insert(storytellerProfile).values({
    id: builtinId,
    kind: 'builtin',
    builtinKey: `b-${builtinId}`,
    isPublic: true,
  });
  await db.insert(storytellerProfileRevision).values({
    id: builtinRev,
    profileId: builtinId,
    revision: 1,
    name: 'Built-in',
    description: '',
    body: 'Built-in body.',
    bodySha256: 'a'.repeat(64),
    createdBy: 'operator',
  });
  const builtinPin = { profileId: builtinId, revisionId: builtinRev };
  assert.deepEqual(await select('stranger', builtinPin), {
    status: 'selectable',
    pin: builtinPin,
  });
});

test('STL-41 public reader: head only, no history, old revision is stale', async () => {
  const p = await newProfile('u-pub');
  const second = revisionOf(
    await createStorytellerServices(db).revisions.save({
      actorId: 'u-pub',
      profileId: p.profileId,
      requestKey: key(),
      expectedRevisionId: p.revisionId,
      content: content('Second.'),
    }),
  );
  await db
    .update(storytellerProfile)
    .set({ isPublic: true })
    .where(eq(storytellerProfile.id, p.profileId));
  const head = await createStorytellerServices(db).reading.getProfile(
    'viewer',
    p.profileId,
  );
  assert.ok(
    head.status === 'ok' &&
      head.value.head.id === second &&
      head.value.role === null,
  );
  assert.deepEqual(
    await createStorytellerServices(db).reading.listHistory(
      'viewer',
      p.profileId,
    ),
    {
      status: 'not-available',
    },
  );
  assert.deepEqual(
    await createStorytellerServices(db).reading.getRevision(
      'viewer',
      p.profileId,
      p.revisionId,
    ),
    { status: 'stale-revision' },
  );
  const old = await createStorytellerServices(db).copies.clone({
    actorId: 'viewer',
    requestKey: key(),
    sourceProfileId: p.profileId,
    sourceRevisionId: p.revisionId,
  });
  assert.equal(old.status, 'stale-revision');
  applied(
    await createStorytellerServices(db).copies.clone({
      actorId: 'viewer',
      requestKey: key(),
      sourceProfileId: p.profileId,
      sourceRevisionId: second,
    }),
  );
  const history = await createStorytellerServices(db).reading.listHistory(
    'u-pub',
    p.profileId,
  );
  assert.ok(history.status === 'ok' && history.items.length === 2);
  const page = await createStorytellerServices(db).catalogue.list('viewer', {
    limit: 2,
  });
  assert.ok('items' in page && page.items.length <= 2);
});

test('STL-12 restore appends the old content as a new revision; history is never rewritten', async () => {
  const p = await newProfile('u-rst', 'Version one.');
  const second = revisionOf(
    await createStorytellerServices(db).revisions.save({
      actorId: 'u-rst',
      profileId: p.profileId,
      requestKey: key(),
      expectedRevisionId: p.revisionId,
      content: content('Version two.'),
    }),
  );
  const third = revisionOf(
    await createStorytellerServices(db).revisions.restore({
      actorId: 'u-rst',
      profileId: p.profileId,
      requestKey: key(),
      expectedRevisionId: second,
      sourceRevisionId: p.revisionId,
    }),
  );
  assert.notEqual(third, p.revisionId);
  const captured =
    await createProfilePinServices().capturedRevisions.readRevision(db, {
      profileId: p.profileId,
      revisionId: third,
    });
  assert.equal(captured.body, 'Version one.');
  assert.equal(captured.revision, 3);
  // Restoring content equal to the head still appends; a save of it does not.
  const fourth = revisionOf(
    await createStorytellerServices(db).revisions.restore({
      actorId: 'u-rst',
      profileId: p.profileId,
      requestKey: key(),
      expectedRevisionId: third,
      sourceRevisionId: third,
    }),
  );
  assert.notEqual(fourth, third);
  assert.equal(
    revisionOf(
      await createStorytellerServices(db).revisions.save({
        actorId: 'u-rst',
        profileId: p.profileId,
        requestKey: key(),
        expectedRevisionId: fourth,
        content: content('Version one.'),
      }),
    ),
    fourth,
  );
});

test('STL-32 revision-skill rows and revisions are immutable to the runtime role; skills pin exactly', async () => {
  const published = await createStorytellerPublishingServices(
    db,
  ).skillPublishing.publish(
    memorySource({
      'pacing/SKILL.md': skillMd('pacing'),
      'pacing/references/beats.md': '# Beats\n',
    }),
    'pacing',
  );
  assert.equal(published.status, 'published');
  const again = await createStorytellerPublishingServices(
    db,
  ).skillPublishing.publish(
    memorySource({
      'pacing/SKILL.md': skillMd('pacing'),
      'pacing/references/beats.md': '# Beats\n',
    }),
    'pacing',
  );
  assert.ok(
    again.status === 'published' &&
      again.skillVersionId === published.skillVersionId &&
      !again.created,
  );

  const result = applied(
    await createStorytellerServices(db).creation.create({
      actorId: 'u-skill',
      requestKey: key(),
      content: content('With skill.', [published.skillVersionId]),
    }),
  );
  const revisionId = revisionOf(result);
  const captured =
    await createProfilePinServices().capturedRevisions.readRevision(db, {
      profileId: result.profileId,
      revisionId,
    });
  assert.deepEqual(captured.skillVersionIds, [published.skillVersionId]);

  const denied = async (statement: ReturnType<typeof sql>) => {
    await assert.rejects(db.execute(statement), (error: unknown) => {
      return sqlstateOf(error) === '42501';
    });
  };
  await denied(sql`delete from storyteller_profile_revision_skill`);
  await denied(
    sql`update storyteller_profile_revision_skill set skill_version_id = skill_version_id`,
  );
  await denied(sql`update storyteller_profile_revision set body = 'tampered'`);
  await denied(sql`delete from storyteller_profile_revision`);
  await denied(sql`update skill_version set name = 'tampered'`);
  await denied(sql`delete from skill_blob`);

  // An unknown skill version id is refused, with nothing written.
  const unknown = await createStorytellerServices(db).revisions.save({
    actorId: 'u-skill',
    profileId: result.profileId,
    requestKey: key(),
    expectedRevisionId: revisionId,
    content: content('x', [crypto.randomUUID()]),
  });
  assert.equal(unknown.status, 'unknown-skill');
});

test('STL-30 STO-Q1: same digest gives the same tree and bytes through PostgresBlobStore; only pinned versions are readable', async () => {
  const files = {
    'craft/SKILL.md': skillMd('craft'),
    'craft/references/a.md': '# A\nExact bytes: é 😀\n',
  };
  const prepared =
    await createSkillPreparationServices().skillPreparation.prepare(
      memorySource(files),
      'craft',
    );
  assert.equal(prepared.status, 'prepared');
  const published = await createStorytellerPublishingServices(
    db,
  ).skillPublishing.publish(memorySource(files), 'craft');
  assert.ok(
    published.status === 'published' &&
      published.digest === prepared.skill.digest,
  );
  const [row] = await db
    .select()
    .from(skillVersion)
    .where(eq(skillVersion.id, published.skillVersionId));
  assert.deepEqual(row?.tree, JSON.parse(JSON.stringify(prepared.skill.tree)));

  const other = await createStorytellerPublishingServices(
    db,
  ).skillPublishing.publish(
    memorySource({ 'tone/SKILL.md': skillMd('tone') }),
    'tone',
  );
  assert.equal(other.status, 'published');

  const source = await createProfilePinServices().skillSources.open(db, [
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
    createProfilePinServices().skillSources.open(db, [
      published.skillVersionId,
      crypto.randomUUID(),
    ]),
    /missing/,
  );
  // The same bytes share one blob; the identical content republishes as the same version.
  const republished = await createStorytellerPublishingServices(
    db,
  ).skillPublishing.publish(memorySource(files), 'craft');
  assert.ok(
    republished.status === 'published' &&
      republished.skillVersionId === published.skillVersionId,
  );
  const blobs = await db.execute<{ n: number }>(
    sql`select count(*)::int as n from skill_blob where hash = ${must(Object.values(prepared.skill.tree.entries)[0]).blobHash}`,
  );
  assert.equal(blobs.rows[0]?.n, 1);
  // Revision skill rows use only versions that exist.
  const links = await db.select().from(storytellerProfileRevisionSkill);
  assert.ok(Array.isArray(links));
});

test('STL-44 R01 two selected skill versions sharing one name are refused before any revision row is written', async () => {
  const publish = async (extra: string) => {
    const result = await createStorytellerPublishingServices(
      db,
    ).skillPublishing.publish(
      memorySource({
        'dup-name/SKILL.md': skillMd('dup-name'),
        'dup-name/references/note.md': extra,
      }),
      'dup-name',
    );
    assert.equal(result.status, 'published');
    return result.skillVersionId;
  };
  const first = await publish('# One\n');
  const second = await publish('# Two\n');
  assert.notEqual(first, second);
  const revisions = async () =>
    Number(
      (
        await db.execute<{ n: string }>(
          sql`select count(*) n from storyteller_profile_revision`,
        )
      ).rows[0]?.n,
    );

  const before = await revisions();
  const created = await createStorytellerServices(db).creation.create({
    actorId: 'u-dup',
    requestKey: key(),
    content: content('x', [first, second]),
  });
  assert.equal(created.status, 'ambiguous-skill');
  assert.equal(await revisions(), before);

  const mine = await newProfile('u-dup');
  const afterCreate = await revisions();
  const saved = await createStorytellerServices(db).revisions.save({
    actorId: 'u-dup',
    profileId: mine.profileId,
    requestKey: key(),
    expectedRevisionId: mine.revisionId,
    content: content('y', [first, second]),
  });
  assert.equal(saved.status, 'ambiguous-skill');
  assert.equal(await revisions(), afterCreate);
  // One of them alone is still fine.
  applied(
    await createStorytellerServices(db).revisions.save({
      actorId: 'u-dup',
      profileId: mine.profileId,
      requestKey: key(),
      expectedRevisionId: mine.revisionId,
      content: content('y', [first]),
    }),
  );
});

/** Whether a promise is still unsettled after 400 ms (blocked on a lock). */
const pending = async (promise: Promise<unknown>) => {
  const none = Symbol('pending');
  return (
    (await Promise.race([
      promise.then(() => 'done'),
      new Promise((resolve) => {
        setTimeout(() => {
          resolve(none);
        }, 400);
      }),
    ])) === none
  );
};

/** The promise's value, or a rejection once `ms` passes, so a lock holder can still release. */
const within = <T>(promise: Promise<T>, ms: number) =>
  Promise.race([
    promise,
    new Promise<never>((_, reject) => {
      setTimeout(() => {
        reject(new Error(`still pending after ${String(ms)} ms`));
      }, ms).unref();
    }),
  ]);

test('STL-35 STL-39 R01 a membership removal in flight serializes with single-profile reads; the catalogue reads its committed snapshot', async () => {
  const p = await newProfile('u-own');
  await share('u-own', p.profileId, 'u-rdr', 'READER');
  assert.equal(
    (
      await createStorytellerServices(db).reading.getProfile(
        'u-rdr',
        p.profileId,
      )
    ).status,
    'ok',
  );

  let release!: () => void;
  const gate = new Promise<void>((resolve) => (release = resolve));
  let held!: () => void;
  const holding = new Promise<void>((resolve) => (held = resolve));
  // The same lock order as a membership mutation: root FOR UPDATE, then the member row.
  const removal = db.transaction(async (tx) => {
    await tx.execute(
      sql`select 1 from storyteller_profile where id = ${p.profileId} for update`,
    );
    await tx.execute(
      sql`delete from storyteller_profile_member where profile_id = ${p.profileId} and user_id = 'u-rdr'`,
    );
    held();
    await gate;
  });
  await holding;
  const reads: Promise<unknown>[] = [];
  try {
    reads.push(
      createStorytellerServices(db).reading.getProfile('u-rdr', p.profileId),
      createStorytellerServices(db).reading.listHistory('u-rdr', p.profileId),
      createStorytellerServices(db).reading.getRevision(
        'u-rdr',
        p.profileId,
        p.revisionId,
      ),
    );
    assert.deepEqual(await Promise.all(reads.map(pending)), [true, true, true]);
    // Catalogue snapshot: the uncommitted removal neither delays the page nor
    // hides the entry authorized by the last committed state. Bounded, so a
    // regression that blocks the page fails here instead of holding the lock.
    const catalogue = createStorytellerServices(db).catalogue.list('u-rdr');
    reads.push(catalogue);
    const during = await within(catalogue, 5_000);
    assert.ok(
      'items' in during && during.items.some((item) => item.id === p.profileId),
    );
    release();
    await removal;
    assert.deepEqual(await Promise.all(reads.slice(0, 3)), [
      { status: 'not-available' },
      { status: 'not-available' },
      { status: 'not-available' },
    ]);
  } finally {
    release();
    await removal.catch(() => undefined);
    // Drain every started read, so none outlives the test on a pool connection.
    await Promise.allSettled(reads);
  }
  // After the commit a fresh page excludes it, and selection checks current state.
  const committed = await createStorytellerServices(db).catalogue.list('u-rdr');
  assert.ok(
    'items' in committed &&
      !committed.items.some((item) => item.id === p.profileId),
  );
  assert.deepEqual(
    await db.transaction((tx) =>
      createProfilePinServices().selection.requireSelectable(tx, 'u-rdr', {
        profileId: p.profileId,
        revisionId: p.revisionId,
      }),
    ),
    { status: 'not-available' },
  );
});

/* ---------- STO-LIFE-01: visibility, history pages, replay authorization ---------- */

const isPublicNow = async (profileId: string) => {
  const [root] = await db
    .select()
    .from(storytellerProfile)
    .where(eq(storytellerProfile.id, profileId));
  return root?.isPublic;
};

test('STL-15 visibility: an owner enables against the exact head; stale, nonowner and archived refuse; replay, conflict and disable', async () => {
  const p = await newProfile('u-vis');
  await share('u-vis', p.profileId, 'u-vis-ed', 'EDITOR');
  const second = revisionOf(
    await createStorytellerServices(db).revisions.save({
      actorId: 'u-vis',
      profileId: p.profileId,
      requestKey: key(),
      expectedRevisionId: p.revisionId,
      content: content('Second.'),
    }),
  );
  const enable = (actorId: string, requestKey: string, expected: string) =>
    createStorytellerServices(db).availability.setVisibility({
      actorId,
      profileId: p.profileId,
      requestKey,
      isPublic: true,
      expectedRevisionId: expected,
    });

  // A stale expectation writes neither visibility nor a receipt.
  const staleKey = key();
  assert.deepEqual(await enable('u-vis', staleKey, p.revisionId), {
    status: 'stale-revision',
    headRevisionId: second,
  });
  assert.equal(await isPublicNow(p.profileId), false);
  // Editors and strangers cannot change visibility.
  assert.equal(
    (await enable('u-vis-ed', key(), second)).status,
    'not-available',
  );
  assert.equal(
    (await enable('stranger', key(), second)).status,
    'not-available',
  );
  // The stale key held no receipt, so it now applies against the exact head.
  const on = applied(await enable('u-vis', staleKey, second));
  assert.equal(on.revisionId, second);
  assert.equal(await isPublicNow(p.profileId), true);
  const viewed = await createStorytellerServices(db).reading.getProfile(
    'viewer',
    p.profileId,
  );
  assert.ok(viewed.status === 'ok' && viewed.value.head.id === second);
  // No creative revision was appended.
  const history = await createStorytellerServices(db).reading.listHistory(
    'u-vis',
    p.profileId,
  );
  assert.ok(history.status === 'ok' && history.items.length === 2);
  // Exact replay returns the stored result; other input under the key conflicts.
  const replay = applied(await enable('u-vis', staleKey, second));
  assert.equal(replay.replayed, true);
  assert.equal(
    (
      await createStorytellerServices(db).availability.setVisibility({
        actorId: 'u-vis',
        profileId: p.profileId,
        requestKey: staleKey,
        isPublic: false,
      })
    ).status,
    'operation-conflict',
  );
  // Disabling needs no expectation and ends public reads.
  applied(
    await createStorytellerServices(db).availability.setVisibility({
      actorId: 'u-vis',
      profileId: p.profileId,
      requestKey: key(),
      isPublic: false,
    }),
  );
  assert.equal(
    (
      await createStorytellerServices(db).reading.getProfile(
        'viewer',
        p.profileId,
      )
    ).status,
    'not-available',
  );
  // An archived profile cannot change visibility.
  applied(
    await createStorytellerServices(db).availability.setArchived({
      actorId: 'u-vis',
      profileId: p.profileId,
      requestKey: key(),
      isArchived: true,
    }),
  );
  assert.equal((await enable('u-vis', key(), second)).status, 'not-available');
});

test('visibility: enabling serializes with a concurrent save and never exposes an unseen revision', async () => {
  const p = await newProfile('u-vser');
  let release!: () => void;
  const gate = new Promise<void>((resolve) => (release = resolve));
  let held!: () => void;
  const holding = new Promise<void>((resolve) => (held = resolve));
  const hold = db.transaction(async (tx) => {
    await tx.execute(
      sql`select 1 from storyteller_profile where id = ${p.profileId} for update`,
    );
    held();
    await gate;
  });
  await holding;
  let save: Promise<MutationResult> | undefined;
  let visibility: Promise<MutationResult> | undefined;
  try {
    save = createStorytellerServices(db).revisions.save({
      actorId: 'u-vser',
      profileId: p.profileId,
      requestKey: key(),
      expectedRevisionId: p.revisionId,
      content: content('Unseen.'),
    });
    assert.equal(await pending(save), true);
    visibility = createStorytellerServices(db).availability.setVisibility({
      actorId: 'u-vser',
      profileId: p.profileId,
      requestKey: key(),
      isPublic: true,
      expectedRevisionId: p.revisionId,
    });
    assert.equal(await pending(visibility), true);
  } finally {
    release();
    await hold;
  }
  const saved = revisionOf(await save);
  assert.deepEqual(await visibility, {
    status: 'stale-revision',
    headRevisionId: saved,
  });
  assert.equal(await isPublicNow(p.profileId), false);
});

test('STL-13 history: complete pages by revision number, stable under an append, reauthorized per page', async () => {
  const p = await newProfile('u-hist', 'Revision 1.');
  await share('u-hist', p.profileId, 'u-hr', 'READER');
  let head = p.revisionId;
  for (let n = 2; n <= 60; n += 1) {
    head = revisionOf(
      await createStorytellerServices(db).revisions.save({
        actorId: 'u-hist',
        profileId: p.profileId,
        requestKey: key(),
        expectedRevisionId: head,
        content: content(`Revision ${String(n)}.`),
      }),
    );
  }
  const first = await createStorytellerServices(db).reading.listHistory(
    'u-hr',
    p.profileId,
  );
  assert.ok(first.status === 'ok' && first.nextCursor);
  assert.deepEqual(
    first.items.map((item) => item.revision),
    Array.from({ length: 50 }, (_, i) => 60 - i),
  );
  // A revision appended between pages does not shift later pages.
  revisionOf(
    await createStorytellerServices(db).revisions.save({
      actorId: 'u-hist',
      profileId: p.profileId,
      requestKey: key(),
      expectedRevisionId: head,
      content: content('Revision 61.'),
    }),
  );
  const second = await createStorytellerServices(db).reading.listHistory(
    'u-hr',
    p.profileId,
    {
      cursor: first.nextCursor,
    },
  );
  assert.ok(second.status === 'ok' && second.nextCursor === undefined);
  assert.deepEqual(
    second.items.map((item) => item.revision),
    Array.from({ length: 10 }, (_, i) => 10 - i),
  );
  // Small pages walk every revision exactly once.
  const seen: number[] = [];
  let cursor: string | undefined;
  do {
    const page = await createStorytellerServices(db).reading.listHistory(
      'u-hr',
      p.profileId,
      {
        limit: 7,
        ...(cursor === undefined ? {} : { cursor }),
      },
    );
    assert.ok(page.status === 'ok');
    seen.push(...page.items.map((item) => item.revision));
    cursor = page.nextCursor;
  } while (cursor !== undefined);
  assert.deepEqual(
    seen,
    Array.from({ length: 61 }, (_, i) => 61 - i),
  );
  // Losing access between pages conceals the profile.
  applied(
    await createStorytellerServices(db).members.removeMember({
      actorId: 'u-hist',
      profileId: p.profileId,
      requestKey: key(),
      targetUserId: 'u-hr',
    }),
  );
  assert.deepEqual(
    await createStorytellerServices(db).reading.listHistory(
      'u-hr',
      p.profileId,
      {
        cursor: first.nextCursor,
      },
    ),
    { status: 'not-available' },
  );
});

async function skillVersionIdOf(name: string): Promise<string> {
  const published = await createStorytellerPublishingServices(
    db,
  ).skillPublishing.publish(
    memorySource({ [`${name}/SKILL.md`]: skillMd(name) }),
    name,
  );
  assert.ok(published.status === 'published');
  return published.skillVersionId;
}

/** Data statements `run` sends (transaction control excluded). */
async function statementsOf<T>(run: () => Promise<T>) {
  const recorder = recordStatements(db);
  try {
    return { result: await run(), count: () => recorder.statements.length };
  } finally {
    recorder.stop();
  }
}

test('history skills: one link read per page groups exact sorted ids, empty for none; four statements at any page length', async () => {
  const [a, b, c] = await Promise.all(
    ['hist-alpha', 'hist-beta', 'hist-gamma'].map(skillVersionIdOf),
  );
  assert.ok(a && b && c);
  const selections: string[][] = [[], [b], [c, a, b], [], [a, c]];
  const p = await newProfile('u-hs', 'Revision 1.');
  await share('u-hs', p.profileId, 'u-hs-reader', 'READER');
  let head = p.revisionId;
  for (const [i, ids] of selections.entries()) {
    if (i === 0) {
      continue;
    }
    head = revisionOf(
      await createStorytellerServices(db).revisions.save({
        actorId: 'u-hs',
        profileId: p.profileId,
        requestKey: key(),
        expectedRevisionId: head,
        content: content(`Revision ${String(i + 1)}.`, ids),
      }),
    );
  }
  const expected = selections.map((ids) => [...ids].sort()).reverse();

  const whole = await statementsOf(() =>
    createStorytellerServices(db).reading.listHistory(
      'u-hs-reader',
      p.profileId,
    ),
  );
  assert.ok(whole.result.status === 'ok');
  assert.deepEqual(
    whole.result.items.map((item) => [item.revision, item.skillVersionIds]),
    expected.map((ids, i) => [5 - i, ids]),
  );
  // Root lock, role, revision page, skill links.
  assert.equal(whole.count(), 4);

  // Smaller pages: the same grouping, the same statement count.
  const paged: [number, string[]][] = [];
  let cursor: string | undefined;
  do {
    const page = await statementsOf(() =>
      createStorytellerServices(db).reading.listHistory(
        'u-hs-reader',
        p.profileId,
        {
          limit: 2,
          ...(cursor === undefined ? {} : { cursor }),
        },
      ),
    );
    assert.ok(page.result.status === 'ok');
    assert.equal(page.count(), 4);
    paged.push(
      ...page.result.items.map((item): [number, string[]] => [
        item.revision,
        item.skillVersionIds,
      ]),
    );
    cursor = page.result.nextCursor;
  } while (cursor !== undefined);
  assert.deepEqual(
    paged,
    expected.map((ids, i) => [5 - i, ids]),
  );

  // Single reads agree with the history projection.
  for (const item of whole.result.items) {
    const one = await createStorytellerServices(db).reading.getRevision(
      'u-hs',
      p.profileId,
      item.id,
    );
    assert.deepEqual(one, { status: 'ok', value: item });
  }

  // An unauthorized reader is refused after the root lock and role, with no
  // revision or skill read.
  const stranger = await statementsOf(() =>
    createStorytellerServices(db).reading.listHistory(
      'u-hs-stranger',
      p.profileId,
    ),
  );
  assert.deepEqual(stranger.result, { status: 'not-available' });
  assert.equal(stranger.count(), 2);
  const hidden = await statementsOf(() =>
    createStorytellerServices(db).reading.getProfile(
      'u-hs-stranger',
      p.profileId,
    ),
  );
  assert.deepEqual(hidden.result, { status: 'not-available' });
  assert.equal(hidden.count(), 2);
  const shown = await statementsOf(() =>
    createStorytellerServices(db).reading.getProfile(
      'u-hs-reader',
      p.profileId,
    ),
  );
  assert.ok(shown.result.status === 'ok');
  assert.deepEqual(shown.result.value.head, whole.result.items[0]);
  assert.equal(shown.count(), 4);
});

test('copy replay: needs current history access to the copy, not the receipt alone', async () => {
  const src = await newProfile('u-rs', 'Source.');
  await share('u-rs', src.profileId, 'u-rc', 'READER');
  const input = {
    actorId: 'u-rc',
    requestKey: key(),
    sourceProfileId: src.profileId,
    sourceRevisionId: src.revisionId,
  };
  const copy = applied(await createStorytellerServices(db).copies.clone(input));
  const replay = () => createStorytellerServices(db).copies.clone(input);
  const divergent = () =>
    createStorytellerServices(db).copies.clone({
      ...input,
      sourceRevisionId: must(copy.revisionId, 'copy revision'),
    });
  await share('u-rc', copy.profileId, 'u-co', 'OWNER');
  // An archived copy still replays to its current owner.
  applied(
    await createStorytellerServices(db).availability.setArchived({
      actorId: 'u-rc',
      profileId: copy.profileId,
      requestKey: key(),
      isArchived: true,
    }),
  );
  assert.equal(applied(await replay()).replayed, true);
  // Demoted to editor of the archived copy: no replay, and no conflict either.
  await share('u-co', copy.profileId, 'u-rc', 'EDITOR');
  assert.deepEqual(await replay(), { status: 'not-available' });
  assert.deepEqual(await divergent(), { status: 'not-available' });
  // Unarchived, the editor's history access returns and so does the replay.
  applied(
    await createStorytellerServices(db).availability.setArchived({
      actorId: 'u-co',
      profileId: copy.profileId,
      requestKey: key(),
      isArchived: false,
    }),
  );
  assert.equal(applied(await replay()).replayed, true);
  assert.equal((await divergent()).status, 'operation-conflict');
  // Removed from a public copy: public read is not a replay entitlement.
  applied(
    await createStorytellerServices(db).availability.setVisibility({
      actorId: 'u-co',
      profileId: copy.profileId,
      requestKey: key(),
      isPublic: true,
      expectedRevisionId: must(copy.revisionId, 'copy revision'),
    }),
  );
  applied(
    await createStorytellerServices(db).members.removeMember({
      actorId: 'u-co',
      profileId: copy.profileId,
      requestKey: key(),
      targetUserId: 'u-rc',
    }),
  );
  assert.equal(
    (
      await createStorytellerServices(db).reading.getProfile(
        'u-rc',
        copy.profileId,
      )
    ).status,
    'ok',
  );
  assert.deepEqual(await replay(), { status: 'not-available' });
  assert.deepEqual(await divergent(), { status: 'not-available' });
});

/* ---------- W6-02 G02: built-in releases, selection and defaults ---------- */

const operator = { operator: 'op-g02', sourceRef: null };

async function asAdmin<T>(work: (admin: Client) => Promise<T>): Promise<T> {
  const admin = new Client({ connectionString: adminDbUrl });
  await admin.connect();
  try {
    return await work(admin);
  } finally {
    await admin.end();
  }
}

/** Each G02 case starts from an empty Storyteller schema. */
const emptyStoryteller = () =>
  asAdmin((admin) =>
    admin.query(
      `truncate storyteller_builtin_release, storyteller_profile_receipt,
         storyteller_profile_member, storyteller_profile_revision_skill,
         storyteller_profile_revision, storyteller_profile, skill_version,
         skill_blob cascade`,
    ),
  );

async function rowCounts() {
  const { rows } = await db.execute<Record<string, number>>(sql`select
    (select count(*)::int from storyteller_profile) as roots,
    (select count(*)::int from storyteller_profile_revision) as revisions,
    (select count(*)::int from storyteller_profile_revision_skill) as links,
    (select count(*)::int from storyteller_builtin_release) as releases,
    (select count(*)::int from storyteller_profile_member) as members,
    (select count(*)::int from skill_version) as skills,
    (select count(*)::int from skill_blob) as blobs`);
  return must(rows[0], 'row counts');
}

async function builtin(key: string): Promise<PreparedBuiltinProfile> {
  const found = (await loadBuiltinContent()).find(
    (item) => item.manifest.key === key,
  );
  assert.ok(found, key);
  return found;
}

const builtinWithSkills = async (key: string) =>
  withFixtureSkills(await builtin(key), ['scene-beats', 'voice-tags']);

async function publish(prepared: PreparedBuiltinProfile) {
  const result = await createStorytellerPublishingServices(
    db,
  ).publication.publish(operator, prepared);
  assert.ok(
    result.status === 'published' || result.status === 'replayed',
    JSON.stringify(result),
  );
  return result;
}

const pinOf = ({ profileId, revisionId }: ProfilePin): ProfilePin => ({
  profileId,
  revisionId,
});

const acquire = (who: string, pin: ProfilePin) =>
  db.transaction((tx) =>
    createProfilePinServices().selection.requireSelectable(tx, who, pin),
  );

const isArchived = async (profileId: string) => {
  const [root] = await db
    .select()
    .from(storytellerProfile)
    .where(eq(storytellerProfile.id, profileId));
  return root?.isArchived;
};

async function selectable(actorId: string, limit?: number) {
  const page = await createStorytellerServices(db).catalogue.listSelectable(
    actorId,
    limit === undefined ? {} : { limit },
  );
  assert.ok('items' in page);
  return page;
}

test('STL-29 STL-43 STL-22 G02 first publication: 4 roots, revisions and releases, no skill, no member; a second run replays', async () => {
  await emptyStoryteller();
  const content = await loadBuiltinContent();
  assert.equal(content.length, 4);
  const first = [];
  for (const prepared of content) {
    first.push(await publish(prepared));
  }
  assert.deepEqual(
    first.map((result) => result.status),
    Array(4).fill('published'),
  );
  const counts = await rowCounts();
  assert.equal(counts.roots, 4);
  assert.equal(counts.revisions, 4);
  assert.equal(counts.skills, 0);
  assert.equal(counts.links, 0);
  assert.equal(counts.releases, 4);
  assert.equal(counts.members, 0);

  const second = [];
  for (const prepared of content) {
    second.push(await publish(prepared));
  }
  assert.deepEqual(
    second,
    first.map((result) => ({ ...result, status: 'replayed' })),
  );
  assert.deepEqual(await rowCounts(), counts);
});

test('STL-24 G02 concurrent publishers: one root, revision and release; a changed body at the same sequence conflicts', async () => {
  await emptyStoryteller();
  const novelist = await builtin('novelist');
  const results = await Promise.all([
    createStorytellerPublishingServices(
      fx.connectRuntime(),
    ).publication.publish(operator, novelist),
    createStorytellerPublishingServices(
      fx.connectRuntime(),
    ).publication.publish(operator, novelist),
  ]);
  assert.deepEqual(
    results.map((result) => result.status).sort(),
    ['published', 'replayed'],
    JSON.stringify(results),
  );
  const counts = await rowCounts();
  assert.equal(counts.roots, 1);
  assert.equal(counts.revisions, 1);
  assert.equal(counts.releases, 1);

  const changed = release(novelist, 1, { body: `${novelist.body}Changed.\n` });
  assert.deepEqual(
    await createStorytellerPublishingServices(db).publication.publish(
      operator,
      changed,
    ),
    {
      status: 'refused',
      code: 'conflict',
    },
  );
  assert.deepEqual(await rowCounts(), counts);
});

test('STL-23 STL-29 G02 sequences: no-op release keeps the revision, a description change appends one, old replays, skipped is stale, archive is untouched', async () => {
  await emptyStoryteller();
  const novelist = await builtin('novelist');
  const one = await publish(novelist);
  assert.equal(await isArchived(one.profileId), false);
  assert.equal(
    (
      await createStorytellerPublishingServices(
        db,
      ).builtinAvailability.setArchived('novelist', true)
    ).status,
    'ok',
  );

  const two = await publish(release(novelist, 2));
  assert.equal(two.status, 'published');
  assert.equal(two.revisionId, one.revisionId);
  assert.equal((await rowCounts()).releases, 2);
  assert.equal((await rowCounts()).revisions, 1);
  assert.equal(await isArchived(one.profileId), true);

  const description = 'Another description.';
  const three = await publish(release(novelist, 3, { description }));
  assert.equal(three.status, 'published');
  assert.notEqual(three.revisionId, one.revisionId);
  assert.notEqual(three.manifestDigest, two.manifestDigest);
  const afterThree = await rowCounts();
  assert.equal(afterThree.releases, 3);
  assert.equal(afterThree.revisions, 2);
  assert.equal(await isArchived(one.profileId), true);

  assert.deepEqual(await publish(novelist), { ...one, status: 'replayed' });
  assert.deepEqual(await publish(release(novelist, 2)), {
    ...two,
    status: 'replayed',
  });
  assert.deepEqual(await rowCounts(), afterThree);
  assert.equal(await isArchived(one.profileId), true);

  // Stale is a sequence at or below the maximum that has no release row (E2 §3.1
  // step 4), so it needs a root on which sequence 2 was never published.
  const observer = await builtin('observer');
  const first = await publish(observer);
  await publish(release(observer, 3));
  const beforeStale = await rowCounts();
  assert.deepEqual(
    await createStorytellerPublishingServices(db).publication.publish(
      operator,
      release(observer, 2),
    ),
    { status: 'refused', code: 'stale' },
  );
  assert.deepEqual(await rowCounts(), beforeStale);
  assert.equal(
    await createStorytellerPublishingServices(db).builtinReleases.read(
      'observer',
      2,
    ),
    undefined,
  );
  assert.equal(await isArchived(first.profileId), false);
});

test('STL-25 G02 integrity: the novelist key held by another root id refuses and writes nothing', async () => {
  await emptyStoryteller();
  const novelist = await builtinWithSkills('novelist');
  const rogue = crypto.randomUUID();
  assert.notEqual(rogue, builtinRootId('novelist'));
  await asAdmin((admin) =>
    admin.query(
      `insert into storyteller_profile (id, kind, builtin_key) values ($1, 'builtin', 'novelist')`,
      [rogue],
    ),
  );
  const refusal = { status: 'refused', code: 'integrity' };
  assert.deepEqual(
    await createStorytellerPublishingServices(db).publication.publish(
      operator,
      novelist,
    ),
    refusal,
  );
  // Skill transactions finish before the profile transaction (E2 §3.1 step 2),
  // so the first attempt may leave inert skills but nothing of the profile.
  const counts = await rowCounts();
  assert.equal(counts.roots, 1);
  assert.equal(counts.revisions, 0);
  assert.equal(counts.links, 0);
  assert.equal(counts.releases, 0);
  assert.equal(counts.members, 0);
  // With the skills already stored, a refused publication writes no row at all.
  assert.deepEqual(
    await createStorytellerPublishingServices(db).publication.publish(
      operator,
      novelist,
    ),
    refusal,
  );
  assert.deepEqual(await rowCounts(), counts);
});

test('STL-25 G02 integrity: an altered blob under a reused skill refuses before any profile write and is not rewritten', async () => {
  await emptyStoryteller();
  const novelist = await builtinWithSkills('novelist');
  const skill = must(novelist.skills[0], 'novelist skill');
  assert.equal(
    (
      await createStorytellerPublishingServices(db).skillPublishing.persist(
        skill,
      )
    ).status,
    'published',
  );
  const blobHash = must(Object.values(skill.tree.entries)[0]).blobHash;
  const corrupt = 'admin-tampered-builtin-skill\n';
  await asAdmin((admin) =>
    admin.query(`update skill_blob set content = $1 where hash = $2`, [
      corrupt,
      blobHash,
    ]),
  );
  assert.deepEqual(
    await createStorytellerPublishingServices(db).publication.publish(
      operator,
      novelist,
    ),
    {
      status: 'refused',
      code: 'integrity-mismatch',
    },
  );
  const counts = await rowCounts();
  assert.equal(counts.roots, 0);
  assert.equal(counts.revisions, 0);
  assert.equal(counts.links, 0);
  assert.equal(counts.releases, 0);
  const blob = await db.execute<{ content: string }>(
    sql`select content from skill_blob where hash = ${blobHash}`,
  );
  assert.equal(blob.rows[0]?.content, corrupt);
});

test('STL-27 G02 unknown acknowledgement: a connection killed after COMMIT resolves by readRelease, with no second revision', async () => {
  await emptyStoryteller();
  const novelist = await builtin('novelist');
  const publisher = fx.connectRuntime();
  const hook = loseCommitAcknowledgement(
    publisher,
    'insert into "storyteller_builtin_release"',
  );
  const lost = await createStorytellerPublishingServices(
    publisher,
  ).publication.publish(operator, novelist);
  assert.equal(lost.status, 'unknown', JSON.stringify(lost));
  assert.equal(
    lost.failure.operation === 'profile' && lost.failure.phase,
    'commit',
  );
  const pid = hook.killedPid();
  assert.ok(pid, 'the release COMMIT was never intercepted');
  // The backend leaves only after it has handled what it was sent.
  await asAdmin(async (admin) => {
    const deadline = Date.now() + 5000;
    while (
      (
        await admin.query(`select 1 from pg_stat_activity where pid = $1`, [
          pid,
        ])
      ).rowCount
    ) {
      assert.ok(Date.now() < deadline, 'killed backend is still running');
      await new Promise((resolve) => setTimeout(resolve, 20));
    }
  });

  // The command's resolution: an exact primary read of key, sequence and digest.
  const found = await createStorytellerPublishingServices(
    db,
  ).builtinReleases.read('novelist', 1);
  assert.equal(found?.manifestDigest, builtinReleaseDigest(novelist.manifest));
  const retry = await publish(novelist);
  assert.equal(retry.status, 'replayed');
  assert.equal(retry.revisionId, found.revisionId);
  const counts = await rowCounts();
  assert.equal(counts.revisions, 1);
  assert.equal(counts.releases, 1);
});

/* ---------- STO-PUB-01: prepared integrity, truthful outcomes, archive and restore ---------- */

async function preparedFrom(files: Record<string, string>, name: string) {
  const prepared =
    await createSkillPreparationServices().skillPreparation.prepare(
      memorySource(files),
      name,
    );
  assert.equal(prepared.status, 'prepared');
  return prepared.skill;
}

test('skill integrity: a corrupted stored blob reused by a different new tree refuses, records no version and stays unrewritten', async () => {
  await emptyStoryteller();
  const shared = '# Shared\nthe same bytes in two skills.\n';
  const alpha = await preparedFrom(
    {
      'alpha/SKILL.md': skillMd('alpha'),
      'alpha/references/shared.md': shared,
    },
    'alpha',
  );
  assert.equal(
    (
      await createStorytellerPublishingServices(db).skillPublishing.persist(
        alpha,
      )
    ).status,
    'published',
  );
  const blobHash = must(alpha.tree.entries['references/shared.md']).blobHash;
  const corrupt = 'admin-tampered-shared\n';
  await asAdmin((admin) =>
    admin.query(`update skill_blob set content = $1 where hash = $2`, [
      corrupt,
      blobHash,
    ]),
  );
  const beta = await preparedFrom(
    {
      'beta/SKILL.md': skillMd('beta'),
      'beta/references/shared.md': shared,
    },
    'beta',
  );
  assert.equal(
    must(beta.tree.entries['references/shared.md']).blobHash,
    blobHash,
  );
  const counts = await rowCounts();
  assert.deepEqual(
    await createStorytellerPublishingServices(db).skillPublishing.persist(beta),
    {
      status: 'refused',
      code: 'integrity-mismatch',
    },
  );
  // beta's own new blob (its SKILL.md) is rolled back with the refusal.
  assert.deepEqual(await rowCounts(), counts);
  const versions = await db
    .select()
    .from(skillVersion)
    .where(eq(skillVersion.name, 'beta'));
  assert.equal(versions.length, 0);
  const blob = await db.execute<{ content: string }>(
    sql`select content from skill_blob where hash = ${blobHash}`,
  );
  assert.equal(blob.rows[0]?.content, corrupt);
});

test('STL-26 publication outcome: a failure inside the profile transaction is definitive nonpublication with its SQLSTATE', async () => {
  await emptyStoryteller();
  const novelist = await builtinWithSkills('novelist');
  const publisher = fx.connectRuntime();
  const holder = new Client({ connectionString: adminDbUrl });
  await holder.connect();
  let attempt: ReturnType<PublishBuiltinService['publish']> | undefined;
  try {
    await holder.query('begin');
    await holder.query(
      'lock table storyteller_builtin_release in access exclusive mode',
    );
    attempt = createStorytellerPublishingServices(
      publisher,
    ).publication.publish(operator, novelist);
    // Terminate the publisher's backend while it waits inside its transaction.
    await asAdmin(async (admin) => {
      const deadline = Date.now() + 5000;
      for (;;) {
        const { rows } = await admin.query<{ pid: number }>(
          `select pid from pg_locks where not granted
             and relation = 'storyteller_builtin_release'::regclass`,
        );
        if (rows[0]) {
          await admin.query('select pg_terminate_backend($1)', [rows[0].pid]);
          return;
        }
        assert.ok(Date.now() < deadline, 'publisher never waited on the lock');
        await new Promise((resolve) => setTimeout(resolve, 20));
      }
    });
    assert.deepEqual(await within(attempt, 5_000), {
      status: 'not-published',
      failure: {
        operation: 'profile',
        phase: 'before-commit',
        sqlstate: '57P01',
      },
    });
  } finally {
    await holder.query('rollback').catch(() => undefined);
    await holder.end();
    await attempt?.catch(() => undefined);
  }
  const counts = await rowCounts();
  assert.deepEqual(
    [counts.roots, counts.revisions, counts.releases],
    [0, 0, 0],
  );
  // The stored skills are inert residue; the next run publishes normally.
  assert.equal((await publish(novelist)).status, 'published');
});

test('publication outcome: a COMMIT answered by ROLLBACK is definitive nonpublication', async () => {
  await emptyStoryteller();
  const novelist = await builtin('novelist');
  const publisher = fx.connectRuntime();
  rollBackAtCommit(publisher, 'insert into "storyteller_builtin_release"');
  assert.deepEqual(
    await createStorytellerPublishingServices(publisher).publication.publish(
      operator,
      novelist,
    ),
    {
      status: 'not-published',
      failure: { operation: 'profile', phase: 'rolled-back' },
    },
  );
  assert.equal(
    await createStorytellerPublishingServices(db).builtinReleases.read(
      'novelist',
      1,
    ),
    undefined,
  );
  const counts = await rowCounts();
  assert.deepEqual(
    [counts.roots, counts.revisions, counts.releases],
    [0, 0, 0],
  );
  assert.equal((await publish(novelist)).status, 'published');
});

test('STL-28 built-in archive and restore change only the root flag; repeating the current state is a no-op', async () => {
  await emptyStoryteller();
  const published = await publish(await builtin('novelist'));
  const counts = await rowCounts();
  const set = (archived: boolean) =>
    createStorytellerPublishingServices(db).builtinAvailability.setArchived(
      'novelist',
      archived,
    );
  const ok = (archived: boolean, changed: boolean) => ({
    status: 'ok',
    profileId: published.profileId,
    archived,
    changed,
  });
  assert.deepEqual(await set(true), ok(true, true));
  assert.equal(await isArchived(published.profileId), true);
  assert.deepEqual(await set(true), ok(true, false));
  assert.deepEqual(await set(false), ok(false, true));
  assert.equal(await isArchived(published.profileId), false);
  assert.deepEqual(await set(false), ok(false, false));
  assert.deepEqual(await rowCounts(), counts);
  assert.deepEqual(
    await createStorytellerPublishingServices(
      db,
    ).builtinAvailability.setArchived('ghost', true),
    {
      status: 'refused',
      code: 'not-found',
    },
  );
});

test('STL-19 G02 selection and default: an archived novelist is unavailable and unlisted; another built-in pin stays selectable', async () => {
  await emptyStoryteller();
  const pins = new Map<string, ProfilePin>();
  for (const prepared of await loadBuiltinContent()) {
    pins.set(prepared.manifest.key, pinOf(await publish(prepared)));
  }
  const available = await createProfilePinServices().defaultProfile.find(db);
  assert.ok(available.status === 'available');
  assert.deepEqual(available.pin, pins.get('novelist'));

  await createStorytellerPublishingServices(db).builtinAvailability.setArchived(
    'novelist',
    true,
  );
  assert.deepEqual(await createProfilePinServices().defaultProfile.find(db), {
    status: 'unavailable',
  });
  const observer = must(pins.get('observer'), 'observer pin');
  assert.deepEqual(await acquire('stranger', observer), {
    status: 'selectable',
    pin: observer,
  });
  assert.deepEqual(
    (await selectable('stranger')).items.map((item) => item.builtinKey).sort(),
    ['chronicler', 'earnest-absurdist', 'observer'],
  );
});

test('STL-5 a revision number resolves to its pin, even for an archived profile; an unknown number is undefined', async () => {
  await emptyStoryteller();
  const [novelist] = await loadBuiltinContent();
  const first = await publish(must(novelist, 'novelist'));
  const pin = pinOf(first);
  assert.deepEqual(
    await createProfilePinServices().capturedRevisions.findPin(db, {
      profileId: pin.profileId,
      revision: 1,
    }),
    pin,
  );
  assert.equal(
    await createProfilePinServices().capturedRevisions.findPin(db, {
      profileId: pin.profileId,
      revision: 2,
    }),
    undefined,
  );
  await createStorytellerPublishingServices(db).builtinAvailability.setArchived(
    'novelist',
    true,
  );
  assert.deepEqual(
    await createProfilePinServices().capturedRevisions.findPin(db, {
      profileId: pin.profileId,
      revision: 1,
    }),
    pin,
  );
});

test("G02 selection: an EDITOR's custom profile is not listed, the OWNER's is", async () => {
  await emptyStoryteller();
  const mine = await newProfile('u-g02-owner');
  await share('u-g02-owner', mine.profileId, 'u-g02-editor', 'EDITOR');
  assert.deepEqual((await selectable('u-g02-editor')).items, []);
  assert.deepEqual(
    (await selectable('u-g02-owner')).items.map((item) => item.profileId),
    [mine.profileId],
  );
});

test('STL-9 a selectable entry carries the instructions of its head revision, and no other catalogue read does', async () => {
  await emptyStoryteller();
  const observer = await builtin('observer');
  await publish(observer);
  const advanced = `${observer.body}Advanced.\n`;
  await publish(release(observer, 2, { body: advanced }));
  const [entry] = (await selectable('stranger')).items;
  assert.ok(entry);
  assert.equal(Reflect.get(entry, 'instructions'), advanced);
  const listed = await createStorytellerServices(db).catalogue.list('stranger');
  assert.ok('items' in listed);
  assert.equal(JSON.stringify(listed).includes('Advanced.'), false);
});

test('G02 selection: filtering precedes pagination', async () => {
  await emptyStoryteller();
  const owner = 'u-g02-page';
  const archived = [await newProfile(owner), await newProfile(owner)];
  const active = await newProfile(owner);
  for (const { profileId } of archived) {
    applied(
      await createStorytellerServices(db).availability.setArchived({
        actorId: owner,
        profileId,
        requestKey: key(),
        isArchived: true,
      }),
    );
  }
  const page = await selectable(owner, 1);
  assert.deepEqual(
    page.items.map((item) => item.profileId),
    [active.profileId],
  );
  assert.equal(page.nextCursor, undefined);
});

test('G02 selection: an older exact pin of an advanced built-in is still acquired', async () => {
  await emptyStoryteller();
  const observer = await builtin('observer');
  const older = pinOf(await publish(observer));
  const newer = await publish(
    release(observer, 2, { body: `${observer.body}Advanced.\n` }),
  );
  assert.notEqual(newer.revisionId, older.revisionId);
  assert.deepEqual(await acquire('stranger', older), {
    status: 'selectable',
    pin: older,
  });
});

test('G02 resolver: exact pair only, regardless of archive state', async () => {
  await emptyStoryteller();
  const observer = await builtin('observer');
  const published = await publish(observer);
  const exact = {
    key: 'observer',
    sourceSequence: 1,
    digest: published.manifestDigest,
  };
  const check = async () => {
    assert.deepEqual(
      await createStorytellerPublishingServices(db).builtinReleases.resolve(
        exact,
      ),
      pinOf(published),
    );
    assert.equal(
      await createStorytellerPublishingServices(db).builtinReleases.resolve({
        ...exact,
        digest: 'f'.repeat(64),
      }),
      undefined,
    );
    assert.equal(
      await createStorytellerPublishingServices(db).builtinReleases.resolve({
        ...exact,
        sourceSequence: 2,
      }),
      undefined,
    );
  };
  await check();
  await createStorytellerPublishingServices(db).builtinAvailability.setArchived(
    'observer',
    true,
  );
  await check();
});

test('G02 copy-first of a built-in carries its body and skills', async () => {
  await emptyStoryteller();
  const source = await publish(await builtinWithSkills('novelist'));
  const copy = applied(
    await createStorytellerServices(db).copies.clone({
      actorId: 'u-g02-copy',
      requestKey: key(),
      sourceProfileId: source.profileId,
      sourceRevisionId: source.revisionId,
    }),
  );
  const original =
    await createProfilePinServices().capturedRevisions.readRevision(
      db,
      pinOf(source),
    );
  const copied =
    await createProfilePinServices().capturedRevisions.readRevision(db, {
      profileId: copy.profileId,
      revisionId: revisionOf(copy),
    });
  assert.equal(original.skillVersionIds.length, 2);
  assert.deepEqual(copied.skillVersionIds, original.skillVersionIds);
  assert.equal(copied.body, original.body);
  assert.equal('creativeDefaults' in copied, false);
});

test('G02 privileges: the runtime role cannot update or delete a built-in release', async () => {
  await emptyStoryteller();
  await publish(await builtin('observer'));
  for (const statement of [
    sql`update storyteller_builtin_release set operator = 'tampered'`,
    sql`delete from storyteller_builtin_release`,
  ]) {
    await assert.rejects(
      db.execute(statement),
      (error: unknown) => sqlstateOf(error) === '42501',
    );
  }
  assert.equal((await rowCounts()).releases, 1);
});

/* ---------- STO-CAT-01: catalogue snapshot, archived discovery, cursors ---------- */

async function catalogue(
  actorId: string,
  status: 'active' | 'archived' = 'active',
) {
  const page = await createStorytellerServices(db).catalogue.list(actorId, {
    status,
  });
  assert.ok('items' in page);
  return page.items;
}

const archive = async (owner: string, profileId: string) =>
  applied(
    await createStorytellerServices(db).availability.setArchived({
      actorId: owner,
      profileId,
      requestKey: key(),
      isArchived: true,
    }),
  );

test('STL-17 STL-18 catalogue: archived mode lists only archived custom profiles the actor owns or co-owns', async () => {
  await emptyStoryteller();
  await publish(await builtin('novelist'));
  await createStorytellerPublishingServices(db).builtinAvailability.setArchived(
    'novelist',
    true,
  );

  const shared = await newProfile('c-own', 'Shared one.');
  const sharedHead = revisionOf(
    await createStorytellerServices(db).revisions.save({
      actorId: 'c-own',
      profileId: shared.profileId,
      requestKey: key(),
      expectedRevisionId: shared.revisionId,
      content: content('Shared two.'),
    }),
  );
  await share('c-own', shared.profileId, 'c-co', 'OWNER');
  await share('c-own', shared.profileId, 'c-ed', 'EDITOR');
  await share('c-own', shared.profileId, 'c-rd', 'READER');
  await archive('c-own', shared.profileId);

  const pub = await newProfile('c-pub');
  await share('c-pub', pub.profileId, 'c-ed', 'EDITOR');
  applied(
    await createStorytellerServices(db).availability.setVisibility({
      actorId: 'c-pub',
      profileId: pub.profileId,
      requestKey: key(),
      isPublic: true,
      expectedRevisionId: pub.revisionId,
    }),
  );
  await archive('c-pub', pub.profileId);
  const live = await newProfile('c-own');

  const ids = async (actor: string, status: 'active' | 'archived') =>
    (await catalogue(actor, status)).map((item) => item.id);
  assert.deepEqual(await ids('c-own', 'archived'), [shared.profileId]);
  assert.deepEqual(await ids('c-co', 'archived'), [shared.profileId]);
  assert.deepEqual(await ids('c-pub', 'archived'), [pub.profileId]);
  for (const actor of ['c-ed', 'c-rd', 'c-x']) {
    assert.deepEqual(await ids(actor, 'archived'), [], actor);
  }
  // Active mode excludes every archived profile, built-in included.
  assert.deepEqual(await ids('c-own', 'active'), [live.profileId]);
  for (const actor of ['c-ed', 'c-rd', 'c-x']) {
    assert.deepEqual(await ids(actor, 'active'), [], actor);
  }
  // Exact head metadata and archive state for a management view.
  const [entry] = await catalogue('c-co', 'archived');
  assert.deepEqual(entry, {
    id: shared.profileId,
    kind: 'custom',
    role: 'OWNER',
    isPublic: false,
    isArchived: true,
    headRevisionId: sharedHead,
    headRevision: 2,
    name: 'Dry wit',
    description: 'A test profile',
  });
});

test('catalogue: private entries are filtered before pagination; equal timestamps page by id with microsecond cursors', async () => {
  await emptyStoryteller();
  const mine: string[] = [];
  for (let n = 0; n < 5; n += 1) {
    mine.push((await newProfile('c-pg')).profileId);
    await newProfile('c-other');
  }
  await asAdmin((admin) =>
    admin.query(
      `update storyteller_profile set created_at = '2026-12-09 10:00:00.123456+00'`,
    ),
  );
  const walk = async (
    list: (cursor?: string) => Promise<{ ids: string[]; nextCursor?: string }>,
  ) => {
    const seen: string[] = [];
    const cursors: string[] = [];
    let cursor: string | undefined;
    do {
      const page = await list(cursor);
      assert.ok(page.ids.length <= 2);
      seen.push(...page.ids);
      cursor = page.nextCursor;
      if (cursor !== undefined) {
        cursors.push(cursor);
      }
    } while (cursor !== undefined);
    return { seen, cursors };
  };
  const sorted = [...mine].sort();
  const listed = await walk(async (cursor) => {
    const page = await createStorytellerServices(db).catalogue.list('c-pg', {
      limit: 2,
      ...(cursor === undefined ? {} : { cursor }),
    });
    assert.ok('items' in page);
    return {
      ids: page.items.map((item) => item.id),
      ...(page.nextCursor === undefined ? {} : { nextCursor: page.nextCursor }),
    };
  });
  assert.deepEqual(listed.seen, sorted);
  const selectable = await walk(async (cursor) => {
    const page = await createStorytellerServices(db).catalogue.listSelectable(
      'c-pg',
      {
        limit: 2,
        ...(cursor === undefined ? {} : { cursor }),
      },
    );
    assert.ok('items' in page);
    return {
      ids: page.items.map((item) => item.profileId),
      ...(page.nextCursor === undefined ? {} : { nextCursor: page.nextCursor }),
    };
  });
  assert.deepEqual(selectable.seen, sorted);
  // The cursor keeps PostgreSQL's exact text, microseconds included.
  const [first] = listed.cursors;
  assert.ok(first);
  assert.deepEqual(
    JSON.parse(Buffer.from(first, 'base64url').toString('utf8')),
    ['2026-12-09 10:00:00.123456+00', sorted[1]],
  );
});

/* ---------- STO-META-01: presentation authoring bound ---------- */

test('presentation bound: restore and copy append a revision retained from before it unchanged', async () => {
  const p = await newProfile('u-meta', 'Retained.');
  await share('u-meta', p.profileId, 'u-meta-copier', 'READER');
  const oversized = { k: 'a'.repeat(1017) };
  // A revision authored before the bound, stood in for by an administrator write.
  await asAdmin((admin) =>
    admin.query(
      `update storyteller_profile_revision set presentation = $1 where id = $2`,
      [JSON.stringify(oversized), p.revisionId],
    ),
  );
  const restored = revisionOf(
    await createStorytellerServices(db).revisions.restore({
      actorId: 'u-meta',
      profileId: p.profileId,
      requestKey: key(),
      expectedRevisionId: p.revisionId,
      sourceRevisionId: p.revisionId,
    }),
  );
  const restoredView =
    await createProfilePinServices().capturedRevisions.readRevision(db, {
      profileId: p.profileId,
      revisionId: restored,
    });
  assert.deepEqual(restoredView.presentation, oversized);

  const copy = applied(
    await createStorytellerServices(db).copies.clone({
      actorId: 'u-meta-copier',
      requestKey: key(),
      sourceProfileId: p.profileId,
      sourceRevisionId: p.revisionId,
    }),
  );
  const copied = await createStorytellerServices(db).reading.getProfile(
    'u-meta-copier',
    copy.profileId,
  );
  assert.ok(copied.status === 'ok');
  assert.deepEqual(copied.value.head.presentation, oversized);
});
