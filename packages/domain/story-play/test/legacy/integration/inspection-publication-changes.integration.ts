// W6-10 T03b: the committed change list of a publication on real SQL, compared with the
// Collections tables. Requires DB_TEST_ADMIN_URL (disposable PostgreSQL only); serial.
// Flat file name on purpose: `test:integration` does not look into subfolders.
// Scope: the authored opening, a generated foundation/opening/continuation chain (create,
// modify, remove), historical stability, 50-row paging, a failed earlier retry, the strong corrupt
// case, and audit INSERT/COMMIT refusal.
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { Client } from 'pg';
import type { StarterPin, StarterRelease } from '@offscreen/content-packages';
import { publishPreparedOpening } from '../../../src/legacy/index.js';
import { inspectionConfigSchema } from '../../../src/legacy/inspection/config.js';
import { designateInTransaction } from '../../../src/legacy/inspection/designation.js';
import { AuditUnavailable } from '../../../src/legacy/inspection/audit.js';
import { readWorkbench } from '../../../src/legacy/inspection/workbench.js';
import {
  readPublicationChanges,
  type ReadPublicationChangesResult,
} from '../../../src/legacy/inspection/publication-changes.js';
import type {
  PublicationChange,
  PublicationChangesPage,
} from '../../../src/legacy/schemas/inspection.js';
import { provision, type StoryPlayFixture } from '../../fixtures/postgres.js';
import {
  publish,
  openManaged,
  publishedFoundation,
  sealFoundation,
  sealPassage,
  seedHeldStory,
  startDecisionStep,
  startOpeningStep,
} from '../../fixtures/publish.js';
import {
  alice,
  queryOne,
  queryRows,
  seedStory,
  setAttemptStatus,
  insertAttempt,
  withMigrator,
  withSuperuser,
} from '../../fixtures/rows.js';
import { bell } from '../../fixtures/starter.js';

const cfg = inspectionConfigSchema.parse({
  OFFSCREEN_DEPLOYMENT: 'development-poc',
  DEV_INSPECTORS: alice.userId,
});

let fx: StoryPlayFixture;
let admin: Client;
let release: StarterRelease;
let pin: StarterPin;

before(async () => {
  fx = await provision();
  admin = new Client({ connectionString: fx.migratorUrl });
  await admin.connect();
  ({ release, pin } = await bell());
});
after(async () => {
  await admin.end().catch(() => undefined);
  await fx.cleanup();
});

interface IdRow extends Record<string, unknown> {
  id: string;
}

interface PublicationEditionRow extends Record<string, unknown> {
  id: string;
  collection_edition: number;
}

interface StoryPublicationRow extends Record<string, unknown> {
  id: string;
  sequence: number;
  collection_edition: number;
}

interface CollectionDocumentRow extends Record<string, unknown> {
  document_id: string;
  version_id: string;
  path: string;
}

interface PublicationChangesAuditRow extends Record<string, unknown> {
  object: string;
  action: string;
  outcome: string;
}

interface PublicationChangesOutcomeRow extends Record<string, unknown> {
  outcome: string;
}

interface CountRow extends Record<string, unknown> {
  n: number;
}

interface PrivilegeRow extends Record<string, unknown> {
  privilege_type: string;
}

interface Pub {
  id: string;
  sequence: number;
  edition: number;
}

type AvailableChangesPage = Extract<
  PublicationChangesPage,
  { state: 'available' }
>;

function atIndex<T>(items: readonly T[], index: number): T {
  const value = items[index];
  assert.ok(value !== undefined, `expected index ${String(index)}`);
  return value;
}

function isAvailableChanges(result: ReadPublicationChangesResult): result is {
  readonly kind: 'ok';
  readonly page: AvailableChangesPage;
} {
  return result.kind === 'ok' && result.page.state === 'available';
}

function availableChanges(
  result: ReadPublicationChangesResult,
): AvailableChangesPage {
  assert.equal(result.kind, 'ok');
  if (!isAvailableChanges(result)) {
    return assert.fail(
      `expected available publication changes page, got ${JSON.stringify(result)}`,
    );
  }
  return result.page;
}

function changePath(change: PublicationChange): string {
  const side = change.after ?? change.before;
  assert.ok(side, 'expected change path');
  return side.path;
}

const rows = <T extends Record<string, unknown>>(
  text: string,
  params: unknown[] = [],
) => queryRows<T>(admin, text, params);

const oneRow = <T extends Record<string, unknown>>(
  text: string,
  params: unknown[] = [],
): Promise<T> => queryOne<T>(admin, text, params);

/** A story with its authored opening published; returns the ids. */
async function published(designated = true) {
  const seeded = await seedStory(fx, { purpose: 'prepared-opening' });
  const root = await queryOne<IdRow>(
    admin,
    'select managed_collection_id as id from story where id = $1',
    [seeded.storyId],
  );
  await fx.runtime.transaction((tx) =>
    publishPreparedOpening(tx, {
      storyId: seeded.storyId,
      userId: alice.userId,
      admissionId: seeded.admissionId,
      collectionId: root.id,
      pin,
      release,
    }),
  );
  if (designated) {
    await fx.runtime.transaction((tx) =>
      designateInTransaction(tx, cfg, alice, seeded.storyId),
    );
  }
  const publication = await oneRow<PublicationEditionRow>(
    'select id, collection_edition::int as collection_edition from story_publication where story_id = $1 and sequence = 1',
    [seeded.storyId],
  );
  return {
    storyId: seeded.storyId,
    collectionId: root.id,
    publicationId: publication.id,
    edition: publication.collection_edition,
  };
}

const read = (
  storyId: string,
  publicationId: string,
  after?: string,
  actor = alice,
) =>
  readPublicationChanges(fx.runtime, cfg, actor, {
    storyId,
    publicationId,
    after,
    requestCorrelation: 'req-changes',
  });

test('the authored opening lists exactly the documents its edition added', async () => {
  const one = await published();
  const page = availableChanges(await read(one.storyId, one.publicationId));
  assert.equal(one.edition, 1);
  assert.equal(page.baseEdition, 0);
  assert.equal(page.edition, 1);
  assert.equal(page.provenance, 'authored');

  const truth = await rows<CollectionDocumentRow>(
    `select document_id, version_id, path from collection_document_version
     where collection_id = $1 and from_edition = 1 order by document_id`,
    [one.collectionId],
  );
  assert.deepEqual(
    page.changes.map((c) => [c.documentId, c.after?.versionId, c.after?.path]),
    truth.map((r) => [r.document_id, r.version_id, r.path]),
  );
  assert.ok(page.changes.every((c) => c.kind === 'added' && c.before === null));
  assert.ok(page.changes.every((c) => c.role !== null));
  assert.equal(page.nextCursor, null);

  // Metadata only: no body, digest or title key anywhere in the response.
  assert.doesNotMatch(JSON.stringify(page), /sha256|digest|title|body|text/i);

  const audit = await oneRow<PublicationChangesAuditRow>(
    `select object, action, outcome from story_diagnostic_access
     where story_id = $1 and action = 'publication-changes'`,
    [one.storyId],
  );
  assert.deepEqual(audit, {
    object: one.publicationId,
    action: 'publication-changes',
    outcome: 'ok',
  });
});

test('a foreign publication, an undesignated story and a bad cursor are refused', async () => {
  const mine = await published();
  const other = await published();
  // Same owner, but the publication belongs to another story.
  assert.deepEqual(await read(mine.storyId, other.publicationId), {
    kind: 'not-found',
  });
  const undesignated = await published(false);
  assert.deepEqual(
    await read(undesignated.storyId, undesignated.publicationId),
    {
      kind: 'not-found',
    },
  );
  assert.deepEqual(await read(mine.storyId, mine.publicationId, 'junk'), {
    kind: 'invalid-cursor',
  });
});

test('a stored edition that breaks base + 1 is corrupt, not an empty list', async () => {
  const one = await published();
  // Fixture-only corruption as a superuser; the generated publication check does not guard this edition.
  await withSuperuser(fx, async (superuser) => {
    await superuser.query("set session_replication_role = 'replica'");
    const moved = await superuser.query(
      'update story_publication set collection_edition = collection_edition + 5 where id = $1',
      [one.publicationId],
    );
    assert.equal(moved.rowCount, 1);
  });
  const result = await read(one.storyId, one.publicationId);
  assert.equal(result.kind, 'corrupt');
  assert.deepEqual(result.page, {
    state: 'unavailable',
    publicationId: one.publicationId,
    coverage: 'corrupt',
  });
  const audit = await oneRow<PublicationChangesOutcomeRow>(
    `select outcome from story_diagnostic_access
      where story_id = $1 and action = 'publication-changes' order by created_at desc limit 1`,
    [one.storyId],
  );
  assert.equal(audit.outcome, 'corrupt');
});

// ---- A generated chain: foundation (63 documents), opening (modify a, add chapter), continuation (remove b)

const BULK = Array.from(
  { length: 60 },
  (_, i) => `bulk/n${String(i).padStart(2, '0')}.md`,
);

async function chain(
  /** Runs once the foundation is the head edition, before any later publication exists. */
  atFoundation?: (storyId: string, publicationId: string) => Promise<void>,
) {
  const files: Record<string, string> = {
    'lore/a.md': 'Alpha',
    'lore/b.md': 'Bravo',
    'lore/c.md': 'Charlie',
  };
  for (const path of BULK) {
    files[path] = `Bulk ${path}`;
  }
  const foundation = await publishedFoundation(fx, files);
  const storyId = foundation.storyId;
  if (atFoundation) {
    await fx.runtime.transaction((tx) =>
      designateInTransaction(tx, cfg, alice, storyId),
    );
    const first = await oneRow<IdRow>(
      'select id from story_publication where story_id = $1 and sequence = 1',
      [storyId],
    );
    await atFoundation(storyId, first.id);
  }
  const h1 = await startOpeningStep(fx, storyId);
  await sealPassage(h1, 'opening', {
    chapter: { path: 'chapter-1.md', text: 'One' },
    files: { 'lore/a.md': 'Alpha changed' },
  });
  await publish(fx, h1);
  const h2 = await startDecisionStep(fx, storyId);
  // Remove b and rename c; the renamed file is selected under its new path.
  await h2.mount().fs.deleteFile('lore/b.md');
  await h2.mount().fs.moveFile('lore/c.md', 'lore/c-renamed.md');
  await sealPassage(h2, 'continuation', {
    chapter: { path: 'chapter-2.md', text: 'Two' },
    files: { 'lore/c-renamed.md': 'Charlie' },
    removed: ['lore/b.md'],
  });
  await publish(fx, h2);
  if (!atFoundation) {
    await fx.runtime.transaction((tx) =>
      designateInTransaction(tx, cfg, alice, storyId),
    );
  }
  const pubs = await rows<StoryPublicationRow>(
    `select id, sequence::int as sequence, collection_edition::int as collection_edition
     from story_publication where story_id = $1 order by sequence`,
    [storyId],
  );
  const root = await oneRow<IdRow>(
    'select managed_collection_id as id from story where id = $1',
    [storyId],
  );
  const mapped: Pub[] = pubs.map((p) => ({
    id: p.id,
    sequence: p.sequence,
    edition: p.collection_edition,
  }));
  assert.equal(mapped.length, 3);
  return {
    storyId,
    collectionId: root.id,
    pubs: [atIndex(mapped, 0), atIndex(mapped, 1), atIndex(mapped, 2)],
  };
}

/** All pages of one publication, following cursors; every page is an available page. */
async function allChanges(storyId: string, publicationId: string) {
  const pages: ReadPublicationChangesResult[] = [];
  const changes: PublicationChange[] = [];
  let cursor: string | undefined;
  do {
    const result = await read(storyId, publicationId, cursor);
    const page = availableChanges(result);
    pages.push(result);
    changes.push(...page.changes);
    cursor = page.nextCursor ?? undefined;
  } while (cursor !== undefined);
  return { pages, changes };
}

/** The Collections truth for one edition: what ended at it and what began at it. */
async function truthAt(collectionId: string, edition: number) {
  const ended = await rows<CollectionDocumentRow>(
    `select document_id, version_id, path from collection_document_version
      where collection_id = $1 and to_edition = $2`,
    [collectionId, edition],
  );
  const began = await rows<CollectionDocumentRow>(
    `select document_id, version_id, path from collection_document_version
      where collection_id = $1 and from_edition = $2`,
    [collectionId, edition],
  );
  const byDoc = new Map<string, { before: unknown; after: unknown }>();
  for (const r of ended) {
    byDoc.set(r.document_id, {
      before: { versionId: r.version_id, path: r.path },
      after: null,
    });
  }
  for (const r of began) {
    const entry = byDoc.get(r.document_id) ?? { before: null, after: null };
    entry.after = { versionId: r.version_id, path: r.path };
    byDoc.set(r.document_id, entry);
  }
  return byDoc;
}

test('an added version whose publication role is missing makes the page corrupt, not shorter', async () => {
  const one = await published();
  await withSuperuser(fx, async (superuser) => {
    await superuser.query("set session_replication_role = 'replica'");
    const gone = await superuser.query(
      `delete from story_publication_document
        where publication_id = $1
          and document_id = (select min(document_id::text)::uuid from story_publication_document
                              where publication_id = $1)`,
      [one.publicationId],
    );
    assert.equal(gone.rowCount, 1);
  });
  const result = await read(one.storyId, one.publicationId);
  assert.equal(result.kind, 'corrupt');
});

test('each edition of a generated chain lists exactly its added, changed and removed documents', async () => {
  const c = await chain();
  assert.deepEqual(
    c.pubs.map((p) => p.sequence),
    [1, 2, 3],
  );
  for (const pub of c.pubs) {
    const { changes } = await allChanges(c.storyId, pub.id);
    const truth = await truthAt(c.collectionId, pub.edition);
    assert.equal(changes.length, truth.size, `edition ${String(pub.edition)}`);
    for (const change of changes) {
      const expected = truth.get(change.documentId);
      assert.ok(expected, change.documentId);
      assert.deepEqual(
        [change.before, change.after],
        [expected.before, expected.after],
      );
    }
  }
  const second = await allChanges(c.storyId, atIndex(c.pubs, 1).id);
  const kinds = Object.fromEntries(
    second.changes.map((x) => [changePath(x), x.kind]),
  );
  assert.equal(kinds['lore/a.md'], 'changed');
  assert.equal(kinds['chapter-1.md'], 'added');
  const third = await allChanges(c.storyId, atIndex(c.pubs, 2).id);
  const removed = third.changes.find((x) => x.kind === 'removed');
  assert.ok(removed);
  assert.ok(removed.before);
  assert.equal(removed.before.path, 'lore/b.md');
  assert.equal(removed.after, null);
  assert.equal(removed.role, null);
  const moved = third.changes.find((x) => x.kind === 'moved');
  assert.ok(moved);
  assert.ok(moved.before && moved.after);
  assert.equal(moved.before.path, 'lore/c.md');
  assert.equal(moved.after.path, 'lore/c-renamed.md');
  assert.ok(
    third.changes.some(
      (x) => x.kind === 'added' && x.after?.path === 'chapter-2.md',
    ),
  );
});

test('a 63-document edition pages 50 then 13 in document id order without duplicates', async () => {
  const c = await chain();
  const { pages, changes } = await allChanges(c.storyId, atIndex(c.pubs, 0).id);
  assert.equal(changes.length, 63);
  assert.equal(pages.length, 2);
  const sizes = pages.map((p) =>
    p.kind === 'ok' && p.page.state === 'available'
      ? p.page.changes.length
      : -1,
  );
  assert.deepEqual(sizes, [50, 13]);
  const ids = changes.map((x) => x.documentId);
  assert.equal(new Set(ids).size, 63);
  assert.deepEqual(ids, [...ids].sort());
});

test('an earlier edition reads the same after later publications', async () => {
  // Read edition 1 while it is the head, then publish editions 2 and 3, then read it again.
  let before: Awaited<ReturnType<typeof allChanges>> | undefined;
  const c = await chain(async (storyId, publicationId) => {
    before = await allChanges(storyId, publicationId);
  });
  assert.ok(before);
  assert.deepEqual(
    c.pubs.map((p) => p.edition),
    [1, 2, 3],
  );
  const after = await allChanges(c.storyId, atIndex(c.pubs, 0).id);
  assert.deepEqual(after.changes, before.changes);
  const truth = await truthAt(c.collectionId, atIndex(c.pubs, 0).edition);
  assert.equal(after.changes.length, truth.size);
  assert.ok(after.changes.every((x) => x.kind === 'added'));
  // The later editions did not leak into the earlier list.
  assert.ok(!after.changes.some((x) => x.after?.path === 'chapter-1.md'));
});

test('only the attempt that published carries the publication id; a failed earlier attempt carries none', async () => {
  const story = await seedHeldStory(fx);
  const failedAttemptId = story.attemptId;
  assert.ok(failedAttemptId);
  // Only one attempt per admission may be live, so the first one fails before the retry starts.
  await setAttemptStatus(fx, failedAttemptId, 'failed_known');
  const retry = await withMigrator(fx, (c) =>
    insertAttempt(c, story.admissionId, 2),
  );
  const h = await openManaged(fx, { ...story, attemptId: retry });
  await sealFoundation(h, { 'lore/a.md': 'Alpha' });
  await publish(fx, h);
  await fx.runtime.transaction((tx) =>
    designateInTransaction(tx, cfg, alice, story.storyId),
  );
  const pub = await oneRow<IdRow>(
    'select id from story_publication where story_id = $1',
    [story.storyId],
  );
  const manifestOf = async (attemptId: string) => {
    const m = await readWorkbench(fx.runtime, cfg, alice, {
      storyId: story.storyId,
      attemptId,
      requestCorrelation: 'req-retry',
    });
    assert.equal(m.kind, 'ok');
    return m.workbench.selected?.publicationId ?? null;
  };
  assert.equal(await manifestOf(retry), pub.id);
  assert.equal(await manifestOf(failedAttemptId), null);
});

test('a read discloses nothing when its audit row cannot be inserted or committed', async () => {
  const c = await chain();
  const before = await oneRow<CountRow>(
    "select count(*)::int as n from story_diagnostic_access where story_id = $1 and action = 'publication-changes'",
    [c.storyId],
  );
  // INSERT refused for the runtime role.
  await withSuperuser(fx, (admin) =>
    admin.query('revoke insert on story_diagnostic_access from game_runtime'),
  );
  try {
    await assert.rejects(
      read(c.storyId, atIndex(c.pubs, 1).id),
      AuditUnavailable,
    );
  } finally {
    await withSuperuser(fx, (admin) =>
      admin.query('grant insert on story_diagnostic_access to game_runtime'),
    );
  }
  // COMMIT refused by a deferred trigger.
  await withSuperuser(fx, async (admin) => {
    await admin.query(
      `create function public.audit_gate() returns trigger language plpgsql as
         $$ begin raise exception 'audit commit refused'; return null; end $$`,
    );
    await admin.query(
      `create constraint trigger audit_gate after insert on story_diagnostic_access
         deferrable initially deferred for each row execute function public.audit_gate()`,
    );
  });
  try {
    // The refusal surfaces at COMMIT as a database error; nothing is returned either way.
    await assert.rejects(read(c.storyId, atIndex(c.pubs, 1).id));
  } finally {
    await withSuperuser(fx, async (admin) => {
      await admin.query('drop trigger audit_gate on story_diagnostic_access');
      await admin.query('drop function public.audit_gate()');
    });
  }
  const after = await oneRow<CountRow>(
    "select count(*)::int as n from story_diagnostic_access where story_id = $1 and action = 'publication-changes'",
    [c.storyId],
  );
  assert.equal(after.n, before.n);
  // With the gate gone, the read works again.
  assert.equal((await read(c.storyId, atIndex(c.pubs, 1).id)).kind, 'ok');
});

test('the runtime role may insert and read audit rows but not change them', async () => {
  const c = await chain();
  await read(c.storyId, atIndex(c.pubs, 0).id);
  const grants = await rows<PrivilegeRow>(
    `select privilege_type from information_schema.role_table_grants
      where grantee = 'game_runtime' and table_name = 'story_diagnostic_access'
      order by privilege_type`,
  );
  assert.deepEqual(
    grants.map((g) => g.privilege_type),
    ['INSERT', 'SELECT'],
  );
});
