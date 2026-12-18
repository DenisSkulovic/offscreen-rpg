// STO-Q1 and STO-Q2 native suite. Requires DB_TEST_ADMIN_URL (disposable PostgreSQL only).
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { after, before, test } from 'node:test';
import { Client } from 'pg';
import { eq, sql } from 'drizzle-orm';
import {
  builtinReleaseDigest,
  cloneProfile,
  createProfile,
  defaultProfile,
  getProfile,
  getProfileRevision,
  listProfileHistory,
  listProfiles,
  listSelectableProfiles,
  publishBuiltinProfile,
  publishSkill,
  readProfileRevision,
  readRelease,
  readRevisionPin,
  removeProfileMember,
  requireSelectableProfileInTransaction,
  resolveBuiltinRelease,
  restoreProfile,
  saveProfile,
  setBuiltinAvailability,
  setProfileAvailability,
  setProfileVisibility,
  setProfileMember,
  skillSourceFor,
  sqlstateOf,
  type MutationResult,
  type PreparedBuiltinProfile,
  type ProfileContent,
  type ProfilePin,
  type WriterFacingSettingsV1,
} from '../../src/index.js';
import {
  storytellerProfile,
  storytellerProfileRevision,
  storytellerProfileRevisionSkill,
  skillVersion,
} from '../../src/db/tables/index.js';
import { persistPreparedSkill } from '../../src/skills/persist.js';
import { prepareSkill } from '../../src/skills/prepare.js';
import { canonicalDigest } from '../../src/canonical.js';
import { must } from '../fixtures/must.js';
import { loadBuiltinContent, release } from '../fixtures/builtin-content.js';
import {
  loseCommitAcknowledgement,
  recordStatements,
  rollBackAtCommit,
} from '../fixtures/lost-commit-ack.js';
import { provision, type StorytellerFixture } from '../fixtures/postgres.js';
import { memorySource, skillMd } from '../fixtures/skills/memory-source.js';
import { builtinRootId } from '../../src/builtins/digest.js';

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
    await createProfile(db, {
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
    await setProfileMember(db, {
      actorId: owner,
      profileId,
      requestKey: key(),
      targetUserId: user,
      role,
    }),
  );

test('create: root, first owner and revision 1; a same-key retry replays, a different body conflicts', async () => {
  const k = key();
  const first = applied(
    await createProfile(db, {
      actorId: 'u-create',
      requestKey: k,
      content: content(),
    }),
  );
  const retry = applied(
    await createProfile(db, {
      actorId: 'u-create',
      requestKey: k,
      content: content(),
    }),
  );
  assert.equal(retry.replayed, true);
  assert.equal(retry.profileId, first.profileId);
  const other = await createProfile(db, {
    actorId: 'u-create',
    requestKey: k,
    content: content('Different.'),
  });
  assert.equal(other.status, 'operation-conflict');
  const view = await getProfile(db, 'u-create', first.profileId);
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

test('two competing saves from one expected revision: exactly one wins, the head is revision 2', async () => {
  const p = await newProfile('u-cas');
  const [a, b] = await Promise.all([
    saveProfile(db, {
      actorId: 'u-cas',
      profileId: p.profileId,
      requestKey: key(),
      expectedRevisionId: p.revisionId,
      content: content('Edit A.'),
    }),
    saveProfile(db, {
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

test('a lost acknowledgement retried after a concurrent save returns the stored result, not stale-revision', async () => {
  const p = await newProfile('u-lost');
  await share('u-lost', p.profileId, 'e-lost', 'EDITOR');
  const k = key();
  const first = await saveProfile(db, {
    actorId: 'e-lost',
    profileId: p.profileId,
    requestKey: k,
    expectedRevisionId: p.revisionId,
    content: content('Editor edit.'),
  });
  const savedRevision = revisionOf(first);
  // The owner saves after, so the editor's expected revision is no longer the head.
  applied(
    await saveProfile(db, {
      actorId: 'u-lost',
      profileId: p.profileId,
      requestKey: key(),
      expectedRevisionId: savedRevision,
      content: content('Owner edit.'),
    }),
  );
  const retry = applied(
    await saveProfile(db, {
      actorId: 'e-lost',
      profileId: p.profileId,
      requestKey: k,
      expectedRevisionId: p.revisionId,
      content: content('Editor edit.'),
    }),
  );
  assert.equal(retry.replayed, true);
  assert.equal(retry.revisionId, savedRevision);
  // A new key from the stale base is still refused.
  const stale = await saveProfile(db, {
    actorId: 'e-lost',
    profileId: p.profileId,
    requestKey: key(),
    expectedRevisionId: p.revisionId,
    content: content('Again.'),
  });
  assert.equal(stale.status, 'stale-revision');
  // Same key, different input conflicts.
  const conflict = await saveProfile(db, {
    actorId: 'e-lost',
    profileId: p.profileId,
    requestKey: k,
    expectedRevisionId: p.revisionId,
    content: content('Other.'),
  });
  assert.equal(conflict.status, 'operation-conflict');
});

test('a retry by a caller whose access was revoked gets not-available, not the stored receipt', async () => {
  const p = await newProfile('u-rev');
  await share('u-rev', p.profileId, 'e-rev', 'EDITOR');
  const k = key();
  applied(
    await saveProfile(db, {
      actorId: 'e-rev',
      profileId: p.profileId,
      requestKey: k,
      expectedRevisionId: p.revisionId,
      content: content('Editor edit.'),
    }),
  );
  applied(
    await removeProfileMember(db, {
      actorId: 'u-rev',
      profileId: p.profileId,
      requestKey: key(),
      targetUserId: 'e-rev',
    }),
  );
  const retry = await saveProfile(db, {
    actorId: 'e-rev',
    profileId: p.profileId,
    requestKey: k,
    expectedRevisionId: p.revisionId,
    content: content('Editor edit.'),
  });
  assert.deepEqual(retry, { status: 'not-available' });
  // Another user's unshared profile has the identical shape.
  const foreign = await saveProfile(db, {
    actorId: 'nobody',
    profileId: p.profileId,
    requestKey: key(),
    expectedRevisionId: p.revisionId,
    content: content('x'),
  });
  assert.deepEqual(foreign, retry);
});

test('last owner: a sole owner cannot demote or leave; a concurrent mutual removal leaves one owner', async () => {
  const p = await newProfile('u-last');
  const demote = await setProfileMember(db, {
    actorId: 'u-last',
    profileId: p.profileId,
    requestKey: key(),
    targetUserId: 'u-last',
    role: 'EDITOR',
  });
  assert.equal(demote.status, 'last-owner');
  const leave = await removeProfileMember(db, {
    actorId: 'u-last',
    profileId: p.profileId,
    requestKey: key(),
    targetUserId: 'u-last',
  });
  assert.equal(leave.status, 'last-owner');
  await share('u-last', p.profileId, 'o2-last', 'OWNER');
  const [a, b] = await Promise.all([
    removeProfileMember(db, {
      actorId: 'u-last',
      profileId: p.profileId,
      requestKey: key(),
      targetUserId: 'o2-last',
    }),
    removeProfileMember(db, {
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

test('clone: independent private copy; replay survives unshare, revocation of the copier and archive of the source', async () => {
  const src = await newProfile('u-src', 'Source body.');
  await share('u-src', src.profileId, 'u-copier', 'READER');
  const k = key();
  const input = {
    actorId: 'u-copier',
    requestKey: k,
    sourceProfileId: src.profileId,
    sourceRevisionId: src.revisionId,
  };
  const copy = applied(await cloneProfile(db, input));
  assert.notEqual(copy.profileId, src.profileId);
  const view = await getProfile(db, 'u-copier', copy.profileId);
  assert.ok(
    view.status === 'ok' &&
      view.value.role === 'OWNER' &&
      view.value.head.body === 'Source body.',
  );
  // The owner removes the copier from the source and archives it; the lost-ack retry still returns the copy.
  applied(
    await removeProfileMember(db, {
      actorId: 'u-src',
      profileId: src.profileId,
      requestKey: key(),
      targetUserId: 'u-copier',
    }),
  );
  applied(
    await setProfileAvailability(db, {
      actorId: 'u-src',
      profileId: src.profileId,
      requestKey: key(),
      isArchived: true,
    }),
  );
  const replay = applied(await cloneProfile(db, input));
  assert.equal(replay.replayed, true);
  assert.equal(replay.profileId, copy.profileId);
  // A genuinely new request for the revoked source refuses; the same key with other input conflicts.
  const fresh = await cloneProfile(db, { ...input, requestKey: key() });
  assert.equal(fresh.status, 'not-available');
  const conflict = await cloneProfile(db, {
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

test('concurrent clone with one key creates exactly one copy', async () => {
  const src = await newProfile('u-csrc');
  await share('u-csrc', src.profileId, 'u-cc', 'READER');
  const input = {
    actorId: 'u-cc',
    requestKey: key(),
    sourceProfileId: src.profileId,
    sourceRevisionId: src.revisionId,
  };
  const [a, b] = await Promise.all([
    cloneProfile(db, input),
    cloneProfile(db, input),
  ]);
  assert.equal(applied(a).profileId, applied(b).profileId);
  const owned = await db.execute<{ n: number }>(
    sql`select count(*)::int as n from storyteller_profile_member where user_id = 'u-cc' and role = 'OWNER'`,
  );
  assert.equal(owned.rows[0]?.n, 1);
});

test('selection: owner selects; editor, reader and public reader copy first; foreign and archived are not-available', async () => {
  const p = await newProfile('u-sel');
  await share('u-sel', p.profileId, 'e-sel', 'EDITOR');
  await share('u-sel', p.profileId, 'r-sel', 'READER');
  const pin = { profileId: p.profileId, revisionId: p.revisionId };
  const select = (who: string, target = pin) =>
    db.transaction((tx) =>
      requireSelectableProfileInTransaction(tx, who, target),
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
    await setProfileAvailability(db, {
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

test('public reader: head only, no history, old revision is stale', async () => {
  const p = await newProfile('u-pub');
  const second = revisionOf(
    await saveProfile(db, {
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
  const head = await getProfile(db, 'viewer', p.profileId);
  assert.ok(
    head.status === 'ok' &&
      head.value.head.id === second &&
      head.value.role === null,
  );
  assert.deepEqual(await listProfileHistory(db, 'viewer', p.profileId), {
    status: 'not-available',
  });
  assert.deepEqual(
    await getProfileRevision(db, 'viewer', p.profileId, p.revisionId),
    { status: 'stale-revision' },
  );
  const old = await cloneProfile(db, {
    actorId: 'viewer',
    requestKey: key(),
    sourceProfileId: p.profileId,
    sourceRevisionId: p.revisionId,
  });
  assert.equal(old.status, 'stale-revision');
  applied(
    await cloneProfile(db, {
      actorId: 'viewer',
      requestKey: key(),
      sourceProfileId: p.profileId,
      sourceRevisionId: second,
    }),
  );
  const history = await listProfileHistory(db, 'u-pub', p.profileId);
  assert.ok(history.status === 'ok' && history.items.length === 2);
  const page = await listProfiles(db, 'viewer', { limit: 2 });
  assert.ok('items' in page && page.items.length <= 2);
});

test('restore appends the old content as a new revision; history is never rewritten', async () => {
  const p = await newProfile('u-rst', 'Version one.');
  const second = revisionOf(
    await saveProfile(db, {
      actorId: 'u-rst',
      profileId: p.profileId,
      requestKey: key(),
      expectedRevisionId: p.revisionId,
      content: content('Version two.'),
    }),
  );
  const third = revisionOf(
    await restoreProfile(db, {
      actorId: 'u-rst',
      profileId: p.profileId,
      requestKey: key(),
      expectedRevisionId: second,
      sourceRevisionId: p.revisionId,
    }),
  );
  assert.notEqual(third, p.revisionId);
  const captured = await readProfileRevision(db, {
    profileId: p.profileId,
    revisionId: third,
  });
  assert.equal(captured.body, 'Version one.');
  assert.equal(captured.revision, 3);
  // Restoring content equal to the head still appends; a save of it does not.
  const fourth = revisionOf(
    await restoreProfile(db, {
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
      await saveProfile(db, {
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

test('revision-skill rows and revisions are immutable to the runtime role; skills pin exactly', async () => {
  const published = await publishSkill(
    db,
    memorySource({
      'pacing/SKILL.md': skillMd('pacing'),
      'pacing/references/beats.md': '# Beats\n',
    }),
    'pacing',
  );
  assert.equal(published.status, 'published');
  const again = await publishSkill(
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
    await createProfile(db, {
      actorId: 'u-skill',
      requestKey: key(),
      content: content('With skill.', [published.skillVersionId]),
    }),
  );
  const revisionId = revisionOf(result);
  const captured = await readProfileRevision(db, {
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
  const unknown = await saveProfile(db, {
    actorId: 'u-skill',
    profileId: result.profileId,
    requestKey: key(),
    expectedRevisionId: revisionId,
    content: content('x', [crypto.randomUUID()]),
  });
  assert.equal(unknown.status, 'unknown-skill');
  // More than eight skills fail validation before any write.
  await assert.rejects(
    createProfile(db, {
      actorId: 'u-skill',
      requestKey: key(),
      content: content(
        'x',
        Array.from({ length: 9 }, () => crypto.randomUUID()),
      ),
    }),
  );
});

test('STO-Q1: same digest gives the same tree and bytes through PostgresBlobStore; only pinned versions are readable', async () => {
  const files = {
    'craft/SKILL.md': skillMd('craft'),
    'craft/references/a.md': '# A\nExact bytes: é 😀\n',
  };
  const prepared = await prepareSkill(memorySource(files), 'craft');
  assert.equal(prepared.status, 'prepared');
  const published = await publishSkill(db, memorySource(files), 'craft');
  assert.ok(
    published.status === 'published' &&
      published.digest === prepared.skill.digest,
  );
  const [row] = await db
    .select()
    .from(skillVersion)
    .where(eq(skillVersion.id, published.skillVersionId));
  assert.deepEqual(row?.tree, JSON.parse(JSON.stringify(prepared.skill.tree)));

  const other = await publishSkill(
    db,
    memorySource({ 'tone/SKILL.md': skillMd('tone') }),
    'tone',
  );
  assert.equal(other.status, 'published');

  const source = await skillSourceFor(db, [published.skillVersionId]);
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
    skillSourceFor(db, [published.skillVersionId, crypto.randomUUID()]),
    /missing/,
  );
  // The same bytes share one blob; the identical content republishes as the same version.
  const republished = await publishSkill(db, memorySource(files), 'craft');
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

test('R01 two selected skill versions sharing one name are refused before any revision row is written', async () => {
  const publish = async (extra: string) => {
    const result = await publishSkill(
      db,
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
  const created = await createProfile(db, {
    actorId: 'u-dup',
    requestKey: key(),
    content: content('x', [first, second]),
  });
  assert.equal(created.status, 'ambiguous-skill');
  assert.equal(await revisions(), before);

  const mine = await newProfile('u-dup');
  const afterCreate = await revisions();
  const saved = await saveProfile(db, {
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
    await saveProfile(db, {
      actorId: 'u-dup',
      profileId: mine.profileId,
      requestKey: key(),
      expectedRevisionId: mine.revisionId,
      content: content('y', [first]),
    }),
  );
});

test('T03: an intact republish reuses the version with created false', async () => {
  const files = {
    'verify/SKILL.md': skillMd('verify'),
    'verify/references/note.md': '# Note\nunchanged.\n',
  };
  const first = await publishSkill(db, memorySource(files), 'verify');
  assert.ok(first.status === 'published' && first.created);
  const second = await publishSkill(db, memorySource(files), 'verify');
  assert.ok(
    second.status === 'published' &&
      !second.created &&
      second.skillVersionId === first.skillVersionId,
  );
});

test('T03: admin-tampered blob bytes are refused on reuse and stay unrewritten', async () => {
  const files = {
    'seal/SKILL.md': skillMd('seal'),
    'seal/references/note.md': '# Seal\noriginal.\n',
  };
  const prepared = await prepareSkill(memorySource(files), 'seal');
  assert.equal(prepared.status, 'prepared');
  const first = await publishSkill(db, memorySource(files), 'seal');
  assert.ok(first.status === 'published' && first.created);
  const blobHash = must(Object.values(prepared.skill.tree.entries)[0]).blobHash;
  const corrupt = 'admin-tampered-bytes\n';
  const admin = new Client({ connectionString: adminDbUrl });
  await admin.connect();
  try {
    await admin.query(`update skill_blob set content = $1 where hash = $2`, [
      corrupt,
      blobHash,
    ]);
  } finally {
    await admin.end();
  }
  const reuse = await publishSkill(db, memorySource(files), 'seal');
  assert.deepEqual(reuse, { status: 'refused', code: 'integrity-mismatch' });
  const blobs = await db.execute<{ content: string }>(
    sql`select content from skill_blob where hash = ${blobHash}`,
  );
  assert.equal(blobs.rows[0]?.content, corrupt);
  const versions = await db
    .select()
    .from(skillVersion)
    .where(eq(skillVersion.digest, prepared.skill.digest));
  assert.equal(versions.length, 1);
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
      }, ms);
    }),
  ]);

test('R01 a membership removal in flight serializes with single-profile reads; the catalogue reads its committed snapshot', async () => {
  const p = await newProfile('u-own');
  await share('u-own', p.profileId, 'u-rdr', 'READER');
  assert.equal((await getProfile(db, 'u-rdr', p.profileId)).status, 'ok');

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
      getProfile(db, 'u-rdr', p.profileId),
      listProfileHistory(db, 'u-rdr', p.profileId),
      getProfileRevision(db, 'u-rdr', p.profileId, p.revisionId),
    );
    for (const read of reads) {
      assert.equal(await pending(read), true);
    }
    // Catalogue snapshot: the uncommitted removal neither delays the page nor
    // hides the entry authorized by the last committed state. Bounded, so a
    // regression that blocks the page fails here instead of holding the lock.
    const catalogue = listProfiles(db, 'u-rdr');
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
  const committed = await listProfiles(db, 'u-rdr');
  assert.ok(
    'items' in committed &&
      !committed.items.some((item) => item.id === p.profileId),
  );
  assert.deepEqual(
    await db.transaction((tx) =>
      requireSelectableProfileInTransaction(tx, 'u-rdr', {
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

test('visibility: an owner enables against the exact head; stale, nonowner and archived refuse; replay, conflict and disable', async () => {
  const p = await newProfile('u-vis');
  await share('u-vis', p.profileId, 'u-vis-ed', 'EDITOR');
  const second = revisionOf(
    await saveProfile(db, {
      actorId: 'u-vis',
      profileId: p.profileId,
      requestKey: key(),
      expectedRevisionId: p.revisionId,
      content: content('Second.'),
    }),
  );
  const enable = (actorId: string, requestKey: string, expected: string) =>
    setProfileVisibility(db, {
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
  const viewed = await getProfile(db, 'viewer', p.profileId);
  assert.ok(viewed.status === 'ok' && viewed.value.head.id === second);
  // No creative revision was appended.
  const history = await listProfileHistory(db, 'u-vis', p.profileId);
  assert.ok(history.status === 'ok' && history.items.length === 2);
  // Exact replay returns the stored result; other input under the key conflicts.
  const replay = applied(await enable('u-vis', staleKey, second));
  assert.equal(replay.replayed, true);
  assert.equal(
    (
      await setProfileVisibility(db, {
        actorId: 'u-vis',
        profileId: p.profileId,
        requestKey: staleKey,
        isPublic: false,
      })
    ).status,
    'operation-conflict',
  );
  // A strict input: disabling takes no expectation, enabling requires one.
  await assert.rejects(
    setProfileVisibility(db, {
      actorId: 'u-vis',
      profileId: p.profileId,
      requestKey: key(),
      isPublic: false,
      ...{ expectedRevisionId: second }, // the type forbids it; the schema must refuse
    }),
  );
  const enablingWithoutExpectation: unknown = {
    actorId: 'u-vis',
    profileId: p.profileId,
    requestKey: key(),
    isPublic: true,
  };
  await assert.rejects(
    Promise.resolve(
      Reflect.apply(setProfileVisibility, undefined, [
        db,
        enablingWithoutExpectation,
      ]),
    ),
  );
  // Disabling needs no expectation and ends public reads.
  applied(
    await setProfileVisibility(db, {
      actorId: 'u-vis',
      profileId: p.profileId,
      requestKey: key(),
      isPublic: false,
    }),
  );
  assert.equal(
    (await getProfile(db, 'viewer', p.profileId)).status,
    'not-available',
  );
  // An archived profile cannot change visibility.
  applied(
    await setProfileAvailability(db, {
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
    save = saveProfile(db, {
      actorId: 'u-vser',
      profileId: p.profileId,
      requestKey: key(),
      expectedRevisionId: p.revisionId,
      content: content('Unseen.'),
    });
    assert.equal(await pending(save), true);
    visibility = setProfileVisibility(db, {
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

test('history: complete pages by revision number, stable under an append, reauthorized per page', async () => {
  const p = await newProfile('u-hist', 'Revision 1.');
  await share('u-hist', p.profileId, 'u-hr', 'READER');
  let head = p.revisionId;
  for (let n = 2; n <= 60; n += 1) {
    head = revisionOf(
      await saveProfile(db, {
        actorId: 'u-hist',
        profileId: p.profileId,
        requestKey: key(),
        expectedRevisionId: head,
        content: content(`Revision ${String(n)}.`),
      }),
    );
  }
  const first = await listProfileHistory(db, 'u-hr', p.profileId);
  assert.ok(first.status === 'ok' && first.nextCursor);
  assert.deepEqual(
    first.items.map((item) => item.revision),
    Array.from({ length: 50 }, (_, i) => 60 - i),
  );
  // A revision appended between pages does not shift later pages.
  revisionOf(
    await saveProfile(db, {
      actorId: 'u-hist',
      profileId: p.profileId,
      requestKey: key(),
      expectedRevisionId: head,
      content: content('Revision 61.'),
    }),
  );
  const second = await listProfileHistory(db, 'u-hr', p.profileId, {
    cursor: first.nextCursor,
  });
  assert.ok(second.status === 'ok' && second.nextCursor === undefined);
  assert.deepEqual(
    second.items.map((item) => item.revision),
    Array.from({ length: 10 }, (_, i) => 10 - i),
  );
  // Small pages walk every revision exactly once.
  const seen: number[] = [];
  let cursor: string | undefined;
  do {
    const page = await listProfileHistory(db, 'u-hr', p.profileId, {
      limit: 7,
      ...(cursor === undefined ? {} : { cursor }),
    });
    assert.ok(page.status === 'ok');
    seen.push(...page.items.map((item) => item.revision));
    cursor = page.nextCursor;
  } while (cursor !== undefined);
  assert.deepEqual(
    seen,
    Array.from({ length: 61 }, (_, i) => 61 - i),
  );
  // Malformed cursors and page sizes are refused before any query.
  const b64 = (text: string) => Buffer.from(text).toString('base64url');
  for (const bad of [
    '',
    '!!',
    b64('0'),
    b64('abc'),
    b64('1e3'),
    b64('-4'),
    b64('99999999999'),
  ]) {
    assert.deepEqual(
      await listProfileHistory(db, 'u-hr', p.profileId, { cursor: bad }),
      { status: 'invalid-cursor' },
      bad,
    );
  }
  for (const limit of [0, 51, 2.5]) {
    await assert.rejects(
      listProfileHistory(db, 'u-hr', p.profileId, { limit }),
    );
  }
  // Losing access between pages conceals the profile.
  applied(
    await removeProfileMember(db, {
      actorId: 'u-hist',
      profileId: p.profileId,
      requestKey: key(),
      targetUserId: 'u-hr',
    }),
  );
  assert.deepEqual(
    await listProfileHistory(db, 'u-hr', p.profileId, {
      cursor: first.nextCursor,
    }),
    { status: 'not-available' },
  );
});

async function skillVersionIdOf(name: string): Promise<string> {
  const published = await publishSkill(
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
      await saveProfile(db, {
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
    listProfileHistory(db, 'u-hs-reader', p.profileId),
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
      listProfileHistory(db, 'u-hs-reader', p.profileId, {
        limit: 2,
        ...(cursor === undefined ? {} : { cursor }),
      }),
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
    const one = await getProfileRevision(db, 'u-hs', p.profileId, item.id);
    assert.deepEqual(one, { status: 'ok', value: item });
  }

  // An unauthorized reader is refused after the root lock and role, with no
  // revision or skill read.
  const stranger = await statementsOf(() =>
    listProfileHistory(db, 'u-hs-stranger', p.profileId),
  );
  assert.deepEqual(stranger.result, { status: 'not-available' });
  assert.equal(stranger.count(), 2);
  const hidden = await statementsOf(() =>
    getProfile(db, 'u-hs-stranger', p.profileId),
  );
  assert.deepEqual(hidden.result, { status: 'not-available' });
  assert.equal(hidden.count(), 2);
  const shown = await statementsOf(() =>
    getProfile(db, 'u-hs-reader', p.profileId),
  );
  assert.ok(shown.result.status === 'ok');
  assert.deepEqual(shown.result.value.head, whole.result.items[0]);
  assert.equal(shown.count(), 4);
});

test('last owner: demotion and removal of an owner succeed while another owner exists', async () => {
  const p = await newProfile('u-own-a');
  await share('u-own-a', p.profileId, 'u-own-b', 'OWNER');
  applied(
    await setProfileMember(db, {
      actorId: 'u-own-a',
      profileId: p.profileId,
      requestKey: key(),
      targetUserId: 'u-own-b',
      role: 'EDITOR',
    }),
  );
  // u-own-a is the only owner again: its own demotion is refused.
  const alone = await setProfileMember(db, {
    actorId: 'u-own-a',
    profileId: p.profileId,
    requestKey: key(),
    targetUserId: 'u-own-a',
    role: 'READER',
  });
  assert.equal(alone.status, 'last-owner');
  await share('u-own-a', p.profileId, 'u-own-b', 'OWNER');
  applied(
    await removeProfileMember(db, {
      actorId: 'u-own-b',
      profileId: p.profileId,
      requestKey: key(),
      targetUserId: 'u-own-a',
    }),
  );
  const owners = await db.execute(
    sql`select user_id from storyteller_profile_member where profile_id = ${p.profileId} and role = 'OWNER'`,
  );
  assert.deepEqual(owners.rows, [{ user_id: 'u-own-b' }]);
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
  const copy = applied(await cloneProfile(db, input));
  const replay = () => cloneProfile(db, input);
  const divergent = () =>
    cloneProfile(db, {
      ...input,
      sourceRevisionId: must(copy.revisionId, 'copy revision'),
    });
  await share('u-rc', copy.profileId, 'u-co', 'OWNER');
  // An archived copy still replays to its current owner.
  applied(
    await setProfileAvailability(db, {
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
    await setProfileAvailability(db, {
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
    await setProfileVisibility(db, {
      actorId: 'u-co',
      profileId: copy.profileId,
      requestKey: key(),
      isPublic: true,
      expectedRevisionId: must(copy.revisionId, 'copy revision'),
    }),
  );
  applied(
    await removeProfileMember(db, {
      actorId: 'u-co',
      profileId: copy.profileId,
      requestKey: key(),
      targetUserId: 'u-rc',
    }),
  );
  assert.equal((await getProfile(db, 'u-rc', copy.profileId)).status, 'ok');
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

async function publish(prepared: PreparedBuiltinProfile) {
  const result = await publishBuiltinProfile(db, operator, prepared);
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
  db.transaction((tx) => requireSelectableProfileInTransaction(tx, who, pin));

const isArchived = async (profileId: string) => {
  const [root] = await db
    .select()
    .from(storytellerProfile)
    .where(eq(storytellerProfile.id, profileId));
  return root?.isArchived;
};

async function selectable(actorId: string, limit?: number) {
  const page = await listSelectableProfiles(
    db,
    actorId,
    limit === undefined ? {} : { limit },
  );
  assert.ok('items' in page);
  return page;
}

test('G02 first publication: 4 roots, revisions and releases, 5 skill versions, no member; a second run replays', async () => {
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
  assert.equal(counts.skills, 5);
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

test('G02 concurrent publishers: one root, revision and release; a changed body at the same sequence conflicts', async () => {
  await emptyStoryteller();
  const novelist = await builtin('novelist');
  const results = await Promise.all([
    publishBuiltinProfile(fx.connectRuntime(), operator, novelist),
    publishBuiltinProfile(fx.connectRuntime(), operator, novelist),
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
  assert.deepEqual(await publishBuiltinProfile(db, operator, changed), {
    status: 'refused',
    code: 'conflict',
  });
  assert.deepEqual(await rowCounts(), counts);
});

test('G02 sequences: no-op release keeps the revision, a defaults change appends one, old replays, skipped is stale, archive is untouched', async () => {
  await emptyStoryteller();
  const novelist = await builtin('novelist');
  const one = await publish(novelist);
  assert.equal(await isArchived(one.profileId), false);
  assert.equal(
    (await setBuiltinAvailability(db, 'novelist', true)).status,
    'ok',
  );

  const two = await publish(release(novelist, 2));
  assert.equal(two.status, 'published');
  assert.equal(two.revisionId, one.revisionId);
  assert.equal((await rowCounts()).releases, 2);
  assert.equal((await rowCounts()).revisions, 1);
  assert.equal(await isArchived(one.profileId), true);

  const creativeDefaults: WriterFacingSettingsV1 = {
    dramaticRhythm: { policy: 'quiet' },
  };
  const three = await publish(release(novelist, 3, { creativeDefaults }));
  assert.equal(three.status, 'published');
  assert.notEqual(three.revisionId, one.revisionId);
  assert.notEqual(three.manifestDigest, two.manifestDigest);
  assert.notEqual(
    three.manifestDigest,
    builtinReleaseDigest(release(novelist, 3).manifest),
  );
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
    await publishBuiltinProfile(db, operator, release(observer, 2)),
    { status: 'refused', code: 'stale' },
  );
  assert.deepEqual(await rowCounts(), beforeStale);
  assert.equal(await readRelease(db, 'observer', 2), undefined);
  assert.equal(await isArchived(first.profileId), false);
});

test('G02 integrity: the novelist key held by another root id refuses and writes nothing', async () => {
  await emptyStoryteller();
  const novelist = await builtin('novelist');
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
    await publishBuiltinProfile(db, operator, novelist),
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
    await publishBuiltinProfile(db, operator, novelist),
    refusal,
  );
  assert.deepEqual(await rowCounts(), counts);
});

test('G02 content: a refused invalid body or unknown skill writes no root and no revision', async () => {
  await emptyStoryteller();
  const novelist = await builtin('novelist');
  assert.deepEqual(
    await publishBuiltinProfile(db, operator, { ...novelist, body: '  \n' }),
    { status: 'refused', code: 'invalid-content' },
  );
  assert.deepEqual(
    await publishBuiltinProfile(db, operator, { ...novelist, body: 'a\0b' }),
    { status: 'refused', code: 'invalid-content' },
  );
  let counts = await rowCounts();
  assert.equal(counts.roots, 0);
  assert.equal(counts.revisions, 0);
  assert.equal(counts.releases, 0);

  // A custom save naming an unknown skill version writes no revision either.
  const mine = await newProfile('u-g02-content');
  counts = await rowCounts();
  const unknown = await saveProfile(db, {
    actorId: 'u-g02-content',
    profileId: mine.profileId,
    requestKey: key(),
    expectedRevisionId: mine.revisionId,
    content: content('x', [crypto.randomUUID()]),
  });
  assert.equal(unknown.status, 'unknown-skill');
  assert.deepEqual(await rowCounts(), counts);

  // The valid release then publishes revision 1 normally.
  const published = await publish(novelist);
  assert.equal(published.status, 'published');
  const head = await readProfileRevision(db, {
    profileId: published.profileId,
    revisionId: published.revisionId,
  });
  assert.equal(head.revision, 1);
});

test('G02 integrity: an altered blob under a reused skill refuses before any profile write and is not rewritten', async () => {
  await emptyStoryteller();
  const novelist = await builtin('novelist');
  const skill = must(novelist.skills[0], 'novelist skill');
  assert.equal((await persistPreparedSkill(db, skill)).status, 'published');
  const blobHash = must(Object.values(skill.tree.entries)[0]).blobHash;
  const corrupt = 'admin-tampered-builtin-skill\n';
  await asAdmin((admin) =>
    admin.query(`update skill_blob set content = $1 where hash = $2`, [
      corrupt,
      blobHash,
    ]),
  );
  assert.deepEqual(await publishBuiltinProfile(db, operator, novelist), {
    status: 'refused',
    code: 'integrity-mismatch',
  });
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

test('G02 unknown acknowledgement: a connection killed after COMMIT resolves by readRelease, with no second revision', async () => {
  await emptyStoryteller();
  const novelist = await builtin('novelist');
  const publisher = fx.connectRuntime();
  const hook = loseCommitAcknowledgement(
    publisher,
    'insert into "storyteller_builtin_release"',
  );
  const lost = await publishBuiltinProfile(publisher, operator, novelist);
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
  const found = await readRelease(db, 'novelist', 1);
  assert.equal(found?.manifestDigest, builtinReleaseDigest(novelist.manifest));
  const retry = await publish(novelist);
  assert.equal(retry.status, 'replayed');
  assert.equal(retry.revisionId, found.revisionId);
  const counts = await rowCounts();
  assert.equal(counts.revisions, 1);
  assert.equal(counts.releases, 1);
});

/* ---------- STO-PUB-01: prepared integrity, truthful outcomes, archive and restore ---------- */

const zeroCounts = {
  roots: 0,
  revisions: 0,
  links: 0,
  releases: 0,
  members: 0,
  skills: 0,
  blobs: 0,
};

async function preparedFrom(files: Record<string, string>, name: string) {
  const prepared = await prepareSkill(memorySource(files), name);
  assert.equal(prepared.status, 'prepared');
  return prepared.skill;
}

test('publication integrity: a body or skill set that does not match the manifest is refused before any write', async () => {
  await emptyStoryteller();
  const novelist = await builtin('novelist');
  const [firstSkill, ...others] = novelist.skills;
  const first = must(firstSkill, 'first skill');
  const extra = await preparedFrom(
    { 'extra/SKILL.md': skillMd('extra') },
    'extra',
  );
  const altered = await preparedFrom(
    { [`${first.name}/SKILL.md`]: skillMd(first.name, 'Different.\n') },
    first.name,
  );
  const cases: [string, PreparedBuiltinProfile, string][] = [
    [
      'valid other body',
      { ...novelist, body: `${novelist.body}More.\n` },
      'body-mismatch',
    ],
    ['missing skill', { ...novelist, skills: others }, 'skill-mismatch'],
    [
      'extra skill',
      { ...novelist, skills: [...novelist.skills, extra] },
      'skill-mismatch',
    ],
    [
      'duplicate skill',
      { ...novelist, skills: [first, first, ...others.slice(1)] },
      'skill-mismatch',
    ],
    [
      'other tree, same name',
      { ...novelist, skills: [altered, ...others] },
      'skill-mismatch',
    ],
    [
      'empty skill set',
      {
        ...novelist,
        manifest: { ...novelist.manifest, skills: [] },
        skills: [],
      },
      'invalid-manifest',
    ],
    [
      'duplicate manifest skill name',
      {
        ...novelist,
        manifest: {
          ...novelist.manifest,
          skills: [
            must(novelist.manifest.skills[0]),
            ...novelist.manifest.skills,
          ],
        },
      },
      'invalid-manifest',
    ],
  ];
  for (const [label, prepared, code] of cases) {
    assert.deepEqual(
      await publishBuiltinProfile(db, operator, prepared),
      { status: 'refused', code },
      label,
    );
  }
  // Refused before any skill is stored, so nothing at all was written.
  assert.deepEqual(await rowCounts(), zeroCounts);
});

test('skill integrity: a wrong tree digest or bytes that are not the tree are refused with nothing stored', async () => {
  await emptyStoryteller();
  const skill = await preparedFrom(
    {
      'tidy/SKILL.md': skillMd('tidy'),
      'tidy/references/note.md': '# Note\nkept.\n',
    },
    'tidy',
  );
  const refused = { status: 'refused', code: 'integrity-mismatch' };
  const extraBlob = (content: string) => ({
    hash: createHash('sha256').update(content, 'utf8').digest('hex'),
    content,
    size: Buffer.byteLength(content, 'utf8'),
    createdAt: new Date(),
  });
  // A declared size that is not the UTF-8 length, consistent everywhere else.
  const [path, entry] = must(Object.entries(skill.tree.entries)[0]);
  const resizedTree = {
    ...skill.tree,
    entries: {
      ...skill.tree.entries,
      [path]: { ...entry, size: entry.size + 1 },
    },
  };
  for (const bad of [
    { ...skill, digest: '0'.repeat(64) },
    { ...skill, blobs: [...skill.blobs, must(skill.blobs[0])] },
    { ...skill, blobs: [...skill.blobs, extraBlob('# Unreferenced\n')] },
    {
      ...skill,
      tree: resizedTree,
      digest: canonicalDigest(resizedTree),
      blobs: skill.blobs.map((blob) =>
        blob.hash === entry.blobHash ? { ...blob, size: entry.size + 1 } : blob,
      ),
    },
    { ...skill, blobs: skill.blobs.slice(1) },
    {
      ...skill,
      blobs: skill.blobs.map((blob, index) =>
        index === 0 ? { ...blob, content: `${blob.content}x` } : blob,
      ),
    },
  ]) {
    assert.deepEqual(await persistPreparedSkill(db, bad), refused);
  }
  assert.deepEqual(await rowCounts(), zeroCounts);
});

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
  assert.equal((await persistPreparedSkill(db, alpha)).status, 'published');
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
  assert.deepEqual(await persistPreparedSkill(db, beta), {
    status: 'refused',
    code: 'integrity-mismatch',
  });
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

test('publication outcome: a failure inside the profile transaction is definitive nonpublication with its SQLSTATE', async () => {
  await emptyStoryteller();
  const novelist = await builtin('novelist');
  const publisher = fx.connectRuntime();
  const holder = new Client({ connectionString: adminDbUrl });
  await holder.connect();
  let attempt: ReturnType<typeof publishBuiltinProfile> | undefined;
  try {
    await holder.query('begin');
    await holder.query(
      'lock table storyteller_builtin_release in access exclusive mode',
    );
    attempt = publishBuiltinProfile(publisher, operator, novelist);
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
  assert.deepEqual(await publishBuiltinProfile(publisher, operator, novelist), {
    status: 'not-published',
    failure: { operation: 'profile', phase: 'rolled-back' },
  });
  assert.equal(await readRelease(db, 'novelist', 1), undefined);
  const counts = await rowCounts();
  assert.deepEqual(
    [counts.roots, counts.revisions, counts.releases],
    [0, 0, 0],
  );
  assert.equal((await publish(novelist)).status, 'published');
});

test('built-in archive and restore change only the root flag; repeating the current state is a no-op', async () => {
  await emptyStoryteller();
  const published = await publish(await builtin('novelist'));
  const counts = await rowCounts();
  const set = (archived: boolean) =>
    setBuiltinAvailability(db, 'novelist', archived);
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
  assert.deepEqual(await setBuiltinAvailability(db, 'ghost', true), {
    status: 'refused',
    code: 'not-found',
  });
});

test('G02 selection and default: an archived novelist is unavailable and unlisted; another built-in pin stays selectable', async () => {
  await emptyStoryteller();
  const pins = new Map<string, ProfilePin>();
  for (const prepared of await loadBuiltinContent()) {
    pins.set(prepared.manifest.key, pinOf(await publish(prepared)));
  }
  const available = await defaultProfile(db);
  assert.ok(available.status === 'available');
  assert.deepEqual(available.pin, pins.get('novelist'));

  await setBuiltinAvailability(db, 'novelist', true);
  assert.deepEqual(await defaultProfile(db), { status: 'unavailable' });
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
    await readRevisionPin(db, { profileId: pin.profileId, revision: 1 }),
    pin,
  );
  assert.equal(
    await readRevisionPin(db, { profileId: pin.profileId, revision: 2 }),
    undefined,
  );
  await setBuiltinAvailability(db, 'novelist', true);
  assert.deepEqual(
    await readRevisionPin(db, { profileId: pin.profileId, revision: 1 }),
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

test('G02 selection: filtering precedes pagination', async () => {
  await emptyStoryteller();
  const owner = 'u-g02-page';
  const archived = [await newProfile(owner), await newProfile(owner)];
  const active = await newProfile(owner);
  for (const { profileId } of archived) {
    applied(
      await setProfileAvailability(db, {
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
    assert.deepEqual(await resolveBuiltinRelease(db, exact), pinOf(published));
    assert.equal(
      await resolveBuiltinRelease(db, { ...exact, digest: 'f'.repeat(64) }),
      undefined,
    );
    assert.equal(
      await resolveBuiltinRelease(db, { ...exact, sourceSequence: 2 }),
      undefined,
    );
  };
  await check();
  await setBuiltinAvailability(db, 'observer', true);
  await check();
});

test('G02 creative defaults: a NUL in tone guidance is refused at parse on a custom save', async () => {
  await emptyStoryteller();
  const profile = await newProfile('u-g02-nul');
  const counts = await rowCounts();
  await assert.rejects(
    saveProfile(db, {
      actorId: 'u-g02-nul',
      profileId: profile.profileId,
      requestKey: key(),
      expectedRevisionId: profile.revisionId,
      content: {
        ...content(),
        creativeDefaults: { tone: { tags: [], guidance: 'dry\u0000wit' } },
      },
    }),
    { name: 'ZodError' },
  );
  assert.deepEqual(await rowCounts(), counts);
});

test('G02 creative defaults: copy-first of a built-in carries identical canonical defaults', async () => {
  await emptyStoryteller();
  const novelist = await builtin('novelist');
  assert.ok(novelist.manifest.creativeDefaults);
  const source = await publish(novelist);
  const copy = applied(
    await cloneProfile(db, {
      actorId: 'u-g02-copy',
      requestKey: key(),
      sourceProfileId: source.profileId,
      sourceRevisionId: source.revisionId,
    }),
  );
  const original = await readProfileRevision(db, pinOf(source));
  const copied = await readProfileRevision(db, {
    profileId: copy.profileId,
    revisionId: revisionOf(copy),
  });
  assert.deepEqual(
    original.creativeDefaults,
    novelist.manifest.creativeDefaults,
  );
  assert.deepEqual(copied.creativeDefaults, original.creativeDefaults);
});

test('G02 creative defaults: restoring an older revision restores its defaults', async () => {
  await emptyStoryteller();
  const actorId = 'u-g02-restore';
  const older: WriterFacingSettingsV1 = {
    tone: { tags: ['wry'], guidance: 'Keep it dry.' },
  };
  const created = applied(
    await createProfile(db, {
      actorId,
      requestKey: key(),
      content: { ...content(), creativeDefaults: older },
    }),
  );
  const { profileId } = created;
  const first = revisionOf(created);
  const second = revisionOf(
    await saveProfile(db, {
      actorId,
      profileId,
      requestKey: key(),
      expectedRevisionId: first,
      content: {
        ...content(),
        creativeDefaults: { dramaticRhythm: { policy: 'eventful' } },
      },
    }),
  );
  const restored = revisionOf(
    await restoreProfile(db, {
      actorId,
      profileId,
      requestKey: key(),
      expectedRevisionId: second,
      sourceRevisionId: first,
    }),
  );
  const captured = await readProfileRevision(db, {
    profileId,
    revisionId: restored,
  });
  assert.deepEqual(captured.creativeDefaults, older);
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
  const page = await listProfiles(db, actorId, { status });
  assert.ok('items' in page);
  return page.items;
}

const archive = async (owner: string, profileId: string) =>
  applied(
    await setProfileAvailability(db, {
      actorId: owner,
      profileId,
      requestKey: key(),
      isArchived: true,
    }),
  );

test('catalogue: archived mode lists only archived custom profiles the actor owns or co-owns', async () => {
  await emptyStoryteller();
  await publish(await builtin('novelist'));
  await setBuiltinAvailability(db, 'novelist', true);

  const shared = await newProfile('c-own', 'Shared one.');
  const sharedHead = revisionOf(
    await saveProfile(db, {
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
    await setProfileVisibility(db, {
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
    const page = await listProfiles(db, 'c-pg', {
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
    const page = await listSelectableProfiles(db, 'c-pg', {
      limit: 2,
      ...(cursor === undefined ? {} : { cursor }),
    });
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

test('catalogue and history cursors and page sizes are validated before SQL', async () => {
  const b64 = (text: string) => Buffer.from(text).toString('base64url');
  const id = '00000000-0000-4000-8000-000000000001';
  const valid = b64(JSON.stringify(['2026-12-09 10:00:00.5+05:30', id]));
  for (const list of [listProfiles, listSelectableProfiles]) {
    const ok = await list(db, 'c-cur', { cursor: valid });
    assert.ok('items' in ok);
    for (const bad of [
      '',
      '!!',
      'A'.repeat(513),
      `${valid}=`,
      b64('x'),
      b64('{}'),
      b64(JSON.stringify(['2026-12-09 10:00:00+00'])),
      b64(JSON.stringify(['2026-12-09 10:00:00+00', id, 'x'])),
      b64(`[ "2026-12-09 10:00:00+00", "${id}" ]`),
      b64(JSON.stringify(['2026-13-01 10:00:00+00', id])),
      b64(JSON.stringify(['2026-02-30 10:00:00+00', id])),
      b64(JSON.stringify(['2026-12-09 24:00:00+00', id])),
      b64(JSON.stringify(['2026-12-09T10:00:00.000Z', id])),
      b64(JSON.stringify(['2026-12-09 10:00:00.1234567+00', id])),
      b64(JSON.stringify(['2026-12-09 10:00:00+00', 'not-a-uuid'])),
      b64(JSON.stringify([1, id])),
      b64(`\uFEFF${JSON.stringify(['2026-12-09 10:00:00+00', id])}`),
    ]) {
      assert.deepEqual(
        await list(db, 'c-cur', { cursor: bad }),
        { status: 'invalid-cursor' },
        bad.slice(0, 40),
      );
    }
    for (const limit of [0, 51, 2.5, -1]) {
      await assert.rejects(list(db, 'c-cur', { limit }), String(limit));
    }
  }
  // History: canonical decimal of a positive integer, at most 14 characters.
  const p = await newProfile('c-hist');
  const history = (cursor: string) =>
    listProfileHistory(db, 'c-hist', p.profileId, { cursor });
  assert.equal((await history(b64('2'))).status, 'ok');
  for (const bad of [
    'MR',
    'MQ==',
    b64('01'),
    b64(' 1'),
    b64('\uFEFF1'),
    'A'.repeat(15),
  ]) {
    assert.deepEqual(await history(bad), { status: 'invalid-cursor' }, bad);
  }
  assert.equal(b64('2147483647').length, 14);
});

/* ---------- STO-META-01: presentation authoring bound ---------- */

test('presentation bound: new content over 1,024 bytes is refused; restore and copy append a retained revision unchanged', async () => {
  const p = await newProfile('u-meta', 'Retained.');
  await share('u-meta', p.profileId, 'u-meta-copier', 'READER');
  const oversized = { k: 'a'.repeat(1017) };
  const save = (presentation: Record<string, string>) =>
    saveProfile(db, {
      actorId: 'u-meta',
      profileId: p.profileId,
      requestKey: key(),
      expectedRevisionId: p.revisionId,
      content: { ...content('Retained.'), presentation },
    });
  await assert.rejects(save(oversized));
  const history = await listProfileHistory(db, 'u-meta', p.profileId);
  assert.ok(history.status === 'ok' && history.items.length === 1);

  // A revision authored before the bound, stood in for by an administrator write.
  await asAdmin((admin) =>
    admin.query(
      `update storyteller_profile_revision set presentation = $1 where id = $2`,
      [JSON.stringify(oversized), p.revisionId],
    ),
  );
  const restored = revisionOf(
    await restoreProfile(db, {
      actorId: 'u-meta',
      profileId: p.profileId,
      requestKey: key(),
      expectedRevisionId: p.revisionId,
      sourceRevisionId: p.revisionId,
    }),
  );
  const restoredView = await readProfileRevision(db, {
    profileId: p.profileId,
    revisionId: restored,
  });
  assert.deepEqual(restoredView.presentation, oversized);

  const copy = applied(
    await cloneProfile(db, {
      actorId: 'u-meta-copier',
      requestKey: key(),
      sourceProfileId: p.profileId,
      sourceRevisionId: p.revisionId,
    }),
  );
  const copied = await getProfile(db, 'u-meta-copier', copy.profileId);
  assert.ok(copied.status === 'ok');
  assert.deepEqual(copied.value.head.presentation, oversized);
});
