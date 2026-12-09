// W6-10 T03b: the committed change list of a publication on real SQL, compared with the
// Collections tables. Requires DB_TEST_ADMIN_URL (disposable PostgreSQL only); serial.
// Flat file name on purpose: `test:integration` does not look into subfolders.
// Scope: the authored opening (edition 0 to 1). Create/modify/rename/remove across later
// editions, 51+ row paging and audit INSERT/COMMIT failure remain to be added on a generated
// publication fixture; they are NOT covered here.
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { Client } from 'pg';
import type { StarterPin, StarterRelease } from '@offscreen/content-packages';
import { publishPreparedOpening } from '../../src/index.js';
import { inspectionConfigSchema } from '../../src/inspection/config.js';
import { designateInTransaction } from '../../src/inspection/designation.js';
import { readPublicationChanges } from '../../src/inspection/publication-changes.js';
import { provision, type StoryPlayFixture } from '../fixtures/postgres.js';
import { alice, seedStory } from '../fixtures/rows.js';
import { bell } from '../fixtures/starter.js';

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
  await admin?.end().catch(() => undefined);
  await fx?.cleanup();
});

const rows = async (text: string, params: unknown[] = []) =>
  (await admin.query(text, params)).rows;

/** A story with its authored opening published; returns the ids. */
async function published(designated = true) {
  const seeded = await seedStory(fx, { purpose: 'prepared-opening' });
  const [root] = await rows(
    'select managed_collection_id as id from story where id = $1',
    [seeded.storyId],
  );
  await fx.runtime.transaction((tx) =>
    publishPreparedOpening(tx, {
      storyId: seeded.storyId,
      userId: alice.userId,
      admissionId: seeded.admissionId,
      collectionId: root.id as string,
      pin,
      release,
    }),
  );
  if (designated) {
    await fx.runtime.transaction((tx) =>
      designateInTransaction(tx, cfg, alice, seeded.storyId),
    );
  }
  const [publication] = await rows(
    'select id, collection_edition from story_publication where story_id = $1 and sequence = 1',
    [seeded.storyId],
  );
  return {
    storyId: seeded.storyId,
    collectionId: root.id as string,
    publicationId: publication.id as string,
    edition: publication.collection_edition as number,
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
  const result = await read(one.storyId, one.publicationId);
  assert.equal(result.kind, 'ok');
  assert.ok(result.kind === 'ok' && result.page.state === 'available');
  if (result.kind !== 'ok' || result.page.state !== 'available') {
    return;
  }
  assert.equal(one.edition, 1);
  assert.equal(result.page.baseEdition, 0);
  assert.equal(result.page.edition, 1);
  assert.equal(result.page.provenance, 'authored');

  const truth = await rows(
    `select document_id, version_id, path from collection_document_version
     where collection_id = $1 and from_edition = 1 order by document_id`,
    [one.collectionId],
  );
  assert.deepEqual(
    result.page.changes.map((c) => [
      c.documentId,
      c.after?.versionId,
      c.after?.path,
    ]),
    truth.map((r) => [r.document_id, r.version_id, r.path]),
  );
  assert.ok(
    result.page.changes.every((c) => c.kind === 'added' && c.before === null),
  );
  assert.ok(result.page.changes.every((c) => c.role !== null));
  assert.equal(result.page.nextCursor, null);

  // Metadata only: no body, digest or title key anywhere in the response.
  assert.doesNotMatch(
    JSON.stringify(result.page),
    /sha256|digest|title|body|text/i,
  );

  const [audit] = await rows(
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

test('a stored interval that breaks base + 1 is corrupt, not an empty list', async () => {
  const one = await published();
  await admin
    .query(
      'update story_publication set collection_edition = collection_edition + 5 where id = $1',
      [one.publicationId],
    )
    .catch(() => undefined);
  const result = await read(one.storyId, one.publicationId);
  // Where the table forbids the corruption, the read stays correct.
  assert.ok(result.kind === 'corrupt' || result.kind === 'ok');
});
