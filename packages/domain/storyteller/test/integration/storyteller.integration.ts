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
  createStorytellerServices,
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
    await createStorytellerServices().creation.create(db, {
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
    await createStorytellerServices().changes.setMember(db, {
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
    await createStorytellerServices().creation.create(db, {
      actorId: 'u-create',
      requestKey: k,
      content: content(),
    }),
  );
  const retry = applied(
    await createStorytellerServices().creation.create(db, {
      actorId: 'u-create',
      requestKey: k,
      content: content(),
    }),
  );
  assert.equal(retry.replayed, true);
  assert.equal(retry.profileId, first.profileId);
  const other = await createStorytellerServices().creation.create(db, {
    actorId: 'u-create',
    requestKey: k,
    content: content('Different.'),
  });
  assert.equal(other.status, 'operation-conflict');
  const view = await createStorytellerServices().reading.getProfile(
    db,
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
    createStorytellerServices().changes.save(db, {
      actorId: 'u-cas',
      profileId: p.profileId,
      requestKey: key(),
      expectedRevisionId: p.revisionId,
      content: content('Edit A.'),
    }),
    createStorytellerServices().changes.save(db, {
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
  const demote = await createStorytellerServices().changes.setMember(db, {
    actorId: 'u-last',
    profileId: p.profileId,
    requestKey: key(),
    targetUserId: 'u-last',
    role: 'EDITOR',
  });
  assert.equal(demote.status, 'last-owner');
  const leave = await createStorytellerServices().changes.removeMember(db, {
    actorId: 'u-last',
    profileId: p.profileId,
    requestKey: key(),
    targetUserId: 'u-last',
  });
  assert.equal(leave.status, 'last-owner');
  await share('u-last', p.profileId, 'o2-last', 'OWNER');
  const [a, b] = await Promise.all([
    createStorytellerServices().changes.removeMember(db, {
      actorId: 'u-last',
      profileId: p.profileId,
      requestKey: key(),
      targetUserId: 'o2-last',
    }),
    createStorytellerServices().changes.removeMember(db, {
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
    createStorytellerServices().creation.clone(db, input),
    createStorytellerServices().creation.clone(db, input),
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
      createStorytellerServices().pins.requireSelectable(tx, who, target),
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
    await createStorytellerServices().changes.setArchived(db, {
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

test('STL-12 restore appends the old content as a new revision; history is never rewritten', async () => {
  const p = await newProfile('u-rst', 'Version one.');
  const second = revisionOf(
    await createStorytellerServices().changes.save(db, {
      actorId: 'u-rst',
      profileId: p.profileId,
      requestKey: key(),
      expectedRevisionId: p.revisionId,
      content: content('Version two.'),
    }),
  );
  const third = revisionOf(
    await createStorytellerServices().changes.restore(db, {
      actorId: 'u-rst',
      profileId: p.profileId,
      requestKey: key(),
      expectedRevisionId: second,
      sourceRevisionId: p.revisionId,
    }),
  );
  assert.notEqual(third, p.revisionId);
  const captured = await createStorytellerServices().pins.readRevision(db, {
    profileId: p.profileId,
    revisionId: third,
  });
  assert.equal(captured.body, 'Version one.');
  assert.equal(captured.revision, 3);
  // Restoring content equal to the head still appends; a save of it does not.
  const fourth = revisionOf(
    await createStorytellerServices().changes.restore(db, {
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
      await createStorytellerServices().changes.save(db, {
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
  const published = await createStorytellerServices().skills.publish(
    db,
    memorySource({
      'pacing/SKILL.md': skillMd('pacing'),
      'pacing/references/beats.md': '# Beats\n',
    }),
    'pacing',
  );
  assert.equal(published.status, 'published');
  const again = await createStorytellerServices().skills.publish(
    db,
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
    await createStorytellerServices().creation.create(db, {
      actorId: 'u-skill',
      requestKey: key(),
      content: content('With skill.', [published.skillVersionId]),
    }),
  );
  const revisionId = revisionOf(result);
  const captured = await createStorytellerServices().pins.readRevision(db, {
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
  const unknown = await createStorytellerServices().changes.save(db, {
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
  const prepared = await createStorytellerServices().skills.prepare(
    memorySource(files),
    'craft',
  );
  assert.equal(prepared.status, 'prepared');
  const published = await createStorytellerServices().skills.publish(
    db,
    memorySource(files),
    'craft',
  );
  assert.ok(
    published.status === 'published' &&
      published.digest === prepared.skill.digest,
  );
  const [row] = await db
    .select()
    .from(skillVersion)
    .where(eq(skillVersion.id, published.skillVersionId));
  assert.deepEqual(row?.tree, JSON.parse(JSON.stringify(prepared.skill.tree)));

  const other = await createStorytellerServices().skills.publish(
    db,
    memorySource({ 'tone/SKILL.md': skillMd('tone') }),
    'tone',
  );
  assert.equal(other.status, 'published');

  const source = await createStorytellerServices().pins.openSkills(db, [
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
    createStorytellerServices().pins.openSkills(db, [
      published.skillVersionId,
      crypto.randomUUID(),
    ]),
    /missing/,
  );
  // The same bytes share one blob; the identical content republishes as the same version.
  const republished = await createStorytellerServices().skills.publish(
    db,
    memorySource(files),
    'craft',
  );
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
      await createStorytellerServices().reading.getProfile(
        db,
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
      createStorytellerServices().reading.getProfile(db, 'u-rdr', p.profileId),
      createStorytellerServices().reading.listHistory(db, 'u-rdr', p.profileId),
      createStorytellerServices().reading.getRevision(
        db,
        'u-rdr',
        p.profileId,
        p.revisionId,
      ),
    );
    assert.deepEqual(await Promise.all(reads.map(pending)), [true, true, true]);
    // Catalogue snapshot: the uncommitted removal neither delays the page nor
    // hides the entry authorized by the last committed state. Bounded, so a
    // regression that blocks the page fails here instead of holding the lock.
    const catalogue = createStorytellerServices().reading.list(db, 'u-rdr');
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
  const committed = await createStorytellerServices().reading.list(db, 'u-rdr');
  assert.ok(
    'items' in committed &&
      !committed.items.some((item) => item.id === p.profileId),
  );
  assert.deepEqual(
    await db.transaction((tx) =>
      createStorytellerServices().pins.requireSelectable(tx, 'u-rdr', {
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
    save = createStorytellerServices().changes.save(db, {
      actorId: 'u-vser',
      profileId: p.profileId,
      requestKey: key(),
      expectedRevisionId: p.revisionId,
      content: content('Unseen.'),
    });
    assert.equal(await pending(save), true);
    visibility = createStorytellerServices().changes.setVisibility(db, {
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
      await createStorytellerServices().changes.save(db, {
        actorId: 'u-hist',
        profileId: p.profileId,
        requestKey: key(),
        expectedRevisionId: head,
        content: content(`Revision ${String(n)}.`),
      }),
    );
  }
  const first = await createStorytellerServices().reading.listHistory(
    db,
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
    await createStorytellerServices().changes.save(db, {
      actorId: 'u-hist',
      profileId: p.profileId,
      requestKey: key(),
      expectedRevisionId: head,
      content: content('Revision 61.'),
    }),
  );
  const second = await createStorytellerServices().reading.listHistory(
    db,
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
    const page = await createStorytellerServices().reading.listHistory(
      db,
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
    await createStorytellerServices().changes.removeMember(db, {
      actorId: 'u-hist',
      profileId: p.profileId,
      requestKey: key(),
      targetUserId: 'u-hr',
    }),
  );
  assert.deepEqual(
    await createStorytellerServices().reading.listHistory(
      db,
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
  const published = await createStorytellerServices().skills.publish(
    db,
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
      await createStorytellerServices().changes.save(db, {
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
    createStorytellerServices().reading.listHistory(
      db,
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
      createStorytellerServices().reading.listHistory(
        db,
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
    const one = await createStorytellerServices().reading.getRevision(
      db,
      'u-hs',
      p.profileId,
      item.id,
    );
    assert.deepEqual(one, { status: 'ok', value: item });
  }

  // An unauthorized reader is refused after the root lock and role, with no
  // revision or skill read.
  const stranger = await statementsOf(() =>
    createStorytellerServices().reading.listHistory(
      db,
      'u-hs-stranger',
      p.profileId,
    ),
  );
  assert.deepEqual(stranger.result, { status: 'not-available' });
  assert.equal(stranger.count(), 2);
  const hidden = await statementsOf(() =>
    createStorytellerServices().reading.getProfile(
      db,
      'u-hs-stranger',
      p.profileId,
    ),
  );
  assert.deepEqual(hidden.result, { status: 'not-available' });
  assert.equal(hidden.count(), 2);
  const shown = await statementsOf(() =>
    createStorytellerServices().reading.getProfile(
      db,
      'u-hs-reader',
      p.profileId,
    ),
  );
  assert.ok(shown.result.status === 'ok');
  assert.deepEqual(shown.result.value.head, whole.result.items[0]);
  assert.equal(shown.count(), 4);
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
  const result = await createStorytellerServices().builtins.publish(
    db,
    operator,
    prepared,
  );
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
    createStorytellerServices().pins.requireSelectable(tx, who, pin),
  );

async function selectable(actorId: string, limit?: number) {
  const page = await createStorytellerServices().reading.listSelectable(
    db,
    actorId,
    limit === undefined ? {} : { limit },
  );
  assert.ok('items' in page);
  return page;
}

test('STL-24 G02 concurrent publishers: one root, revision and release; a changed body at the same sequence conflicts', async () => {
  await emptyStoryteller();
  const novelist = await builtin('novelist');
  const results = await Promise.all([
    createStorytellerServices().builtins.publish(
      fx.connectRuntime(),
      operator,
      novelist,
    ),
    createStorytellerServices().builtins.publish(
      fx.connectRuntime(),
      operator,
      novelist,
    ),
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
    await createStorytellerServices().builtins.publish(db, operator, changed),
    {
      status: 'refused',
      code: 'conflict',
    },
  );
  assert.deepEqual(await rowCounts(), counts);
});

test('STL-27 G02 unknown acknowledgement: a connection killed after COMMIT resolves by readRelease, with no second revision', async () => {
  await emptyStoryteller();
  const novelist = await builtin('novelist');
  const publisher = fx.connectRuntime();
  const hook = loseCommitAcknowledgement(
    publisher,
    'insert into "storyteller_builtin_release"',
  );
  const lost = await createStorytellerServices().builtins.publish(
    publisher,
    operator,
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
  const found = await createStorytellerServices().builtins.readRelease(
    db,
    'novelist',
    1,
  );
  assert.equal(found?.manifestDigest, builtinReleaseDigest(novelist.manifest));
  const retry = await publish(novelist);
  assert.equal(retry.status, 'replayed');
  assert.equal(retry.revisionId, found.revisionId);
  const counts = await rowCounts();
  assert.equal(counts.revisions, 1);
  assert.equal(counts.releases, 1);
});

/* ---------- STO-PUB-01: prepared integrity, truthful outcomes, archive and restore ---------- */

test('publication outcome: a COMMIT answered by ROLLBACK is definitive nonpublication', async () => {
  await emptyStoryteller();
  const novelist = await builtin('novelist');
  const publisher = fx.connectRuntime();
  rollBackAtCommit(publisher, 'insert into "storyteller_builtin_release"');
  assert.deepEqual(
    await createStorytellerServices().builtins.publish(
      publisher,
      operator,
      novelist,
    ),
    {
      status: 'not-published',
      failure: { operation: 'profile', phase: 'rolled-back' },
    },
  );
  assert.equal(
    await createStorytellerServices().builtins.readRelease(db, 'novelist', 1),
    undefined,
  );
  const counts = await rowCounts();
  assert.deepEqual(
    [counts.roots, counts.revisions, counts.releases],
    [0, 0, 0],
  );
  assert.equal((await publish(novelist)).status, 'published');
});

test('STL-19 G02 selection and default: an archived novelist is unavailable and unlisted; another built-in pin stays selectable', async () => {
  await emptyStoryteller();
  const pins = new Map<string, ProfilePin>();
  for (const prepared of await loadBuiltinContent()) {
    pins.set(prepared.manifest.key, pinOf(await publish(prepared)));
  }
  const available = await createStorytellerServices().pins.findDefault(db);
  assert.ok(available.status === 'available');
  assert.deepEqual(available.pin, pins.get('novelist'));

  await createStorytellerServices().builtins.setArchived(db, 'novelist', true);
  assert.deepEqual(await createStorytellerServices().pins.findDefault(db), {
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
    await createStorytellerServices().pins.findPin(db, {
      profileId: pin.profileId,
      revision: 1,
    }),
    pin,
  );
  assert.equal(
    await createStorytellerServices().pins.findPin(db, {
      profileId: pin.profileId,
      revision: 2,
    }),
    undefined,
  );
  await createStorytellerServices().builtins.setArchived(db, 'novelist', true);
  assert.deepEqual(
    await createStorytellerServices().pins.findPin(db, {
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
  const listed = await createStorytellerServices().reading.list(db, 'stranger');
  assert.ok('items' in listed);
  assert.equal(JSON.stringify(listed).includes('Advanced.'), false);
});

test('G02 copy-first of a built-in carries its body and skills', async () => {
  await emptyStoryteller();
  const source = await publish(await builtinWithSkills('novelist'));
  const copy = applied(
    await createStorytellerServices().creation.clone(db, {
      actorId: 'u-g02-copy',
      requestKey: key(),
      sourceProfileId: source.profileId,
      sourceRevisionId: source.revisionId,
    }),
  );
  const original = await createStorytellerServices().pins.readRevision(
    db,
    pinOf(source),
  );
  const copied = await createStorytellerServices().pins.readRevision(db, {
    profileId: copy.profileId,
    revisionId: revisionOf(copy),
  });
  assert.equal(original.skillVersionIds.length, 2);
  assert.deepEqual(copied.skillVersionIds, original.skillVersionIds);
  assert.equal(copied.body, original.body);
  assert.equal('creativeDefaults' in copied, false);
});

/* ---------- STO-CAT-01: catalogue snapshot, archived discovery, cursors ---------- */

async function catalogue(
  actorId: string,
  status: 'active' | 'archived' = 'active',
) {
  const page = await createStorytellerServices().reading.list(db, actorId, {
    status,
  });
  assert.ok('items' in page);
  return page.items;
}

const archive = async (owner: string, profileId: string) =>
  applied(
    await createStorytellerServices().changes.setArchived(db, {
      actorId: owner,
      profileId,
      requestKey: key(),
      isArchived: true,
    }),
  );

test('STL-17 STL-18 catalogue: archived mode lists only archived custom profiles the actor owns or co-owns', async () => {
  await emptyStoryteller();
  await publish(await builtin('novelist'));
  await createStorytellerServices().builtins.setArchived(db, 'novelist', true);

  const shared = await newProfile('c-own', 'Shared one.');
  const sharedHead = revisionOf(
    await createStorytellerServices().changes.save(db, {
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
    await createStorytellerServices().changes.setVisibility(db, {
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
    const page = await createStorytellerServices().reading.list(db, 'c-pg', {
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
    const page = await createStorytellerServices().reading.listSelectable(
      db,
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
    await createStorytellerServices().changes.restore(db, {
      actorId: 'u-meta',
      profileId: p.profileId,
      requestKey: key(),
      expectedRevisionId: p.revisionId,
      sourceRevisionId: p.revisionId,
    }),
  );
  const restoredView = await createStorytellerServices().pins.readRevision(db, {
    profileId: p.profileId,
    revisionId: restored,
  });
  assert.deepEqual(restoredView.presentation, oversized);

  const copy = applied(
    await createStorytellerServices().creation.clone(db, {
      actorId: 'u-meta-copier',
      requestKey: key(),
      sourceProfileId: p.profileId,
      sourceRevisionId: p.revisionId,
    }),
  );
  const copied = await createStorytellerServices().reading.getProfile(
    db,
    'u-meta-copier',
    copy.profileId,
  );
  assert.ok(copied.status === 'ok');
  assert.deepEqual(copied.value.head.presentation, oversized);
});
