// WVW-08 T06b part 3 native suite: publication bodies, storage, prepared opening, CAM-Q5
// at-hand, and archive reads. Requires DB_TEST_ADMIN_URL (disposable PostgreSQL only); serial.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { after, before, test } from 'node:test';
import { Client } from 'pg';
import { CodecBusyError } from '@offscreen/text-versioning';
import { AuthorityDenied } from '@offscreen/stories';
import {
  readArchiveDocument,
  readArchiveDocuments,
  readDocumentHistory,
} from '../../../src/legacy/reads/archive.js';
import { listPublications } from '../../../src/legacy/reads/publications.js';
import { eraseContent } from '../../../src/legacy/content/erase.js';
import {
  preparePublication,
  PublicationRefusal,
} from '../../../src/legacy/publication/prepare.js';
import { publishGenerated } from '../../../src/legacy/publication/publish-attempt.js';
import { commitPreparedOpening } from '../../../src/legacy/publication/prepared-opening.js';
import { attemptRow, storedProposal } from '../../fixtures/seal.js';
import { codecBusyAt } from '../../fixtures/codec.js';
import { storyPublicationDocument } from '../../../src/legacy/db/tables/index.js';
import { provision, type StoryPlayFixture } from '../../fixtures/postgres.js';
import { insertAttempt } from '../../fixtures/publication.js';
import {
  addMember,
  alice,
  bob,
  queryOne,
  queryRows,
  seedStory,
  setAttemptStatus,
  sha256,
  withMigrator,
} from '../../fixtures/rows.js';
import {
  competingEdition,
  seedHeldStory,
  openManaged,
  prepareOf,
  publish,
  publishedChain,
  publishedFoundation,
  recordServed,
  sealFoundation,
  sealPassage,
  startDecisionStep,
  startOpeningStep,
  workingDocumentId,
  writeCounts,
} from '../../fixtures/publish.js';

let fx: StoryPlayFixture;
let c: Client;

before(async () => {
  fx = await provision();
  c = new Client({ connectionString: fx.migratorUrl });
  await c.connect();
});

after(async () => {
  await c.end().catch(() => undefined);
  await fx.cleanup();
});

interface IdRow extends Record<string, unknown> {
  id: string;
}

interface CountRow extends Record<string, unknown> {
  n: number;
}

interface StatusRow extends Record<string, unknown> {
  status: string;
}

interface EditionRow extends Record<string, unknown> {
  edition: number;
}

interface ContentErasureRow extends Record<string, unknown> {
  erased: boolean;
  no_payload: boolean;
}

interface RetainedDraftRow extends Record<string, unknown> {
  content_digest: string;
  class: string;
  erased_at: string | null;
}

interface ReleasedDraftRow extends Record<string, unknown> {
  released_at_sequence: number | null;
}

interface ErasedAtRow extends Record<string, unknown> {
  erased_at: string | null;
}

interface PublicationRow extends Record<string, unknown> {
  kind: string;
  provenance: string;
  passage_ordinal: number | null;
  attempt_id: string | null;
  offered_intentions: unknown;
}

interface PassageTextRow extends Record<string, unknown> {
  doc: string;
  ver: string;
  ed: number;
}

const rows = <T extends Record<string, unknown>>(
  text: string,
  params: unknown[] = [],
) => queryRows<T>(c, text, params);

const one = <T extends Record<string, unknown>>(
  text: string,
  params: unknown[] = [],
) => queryOne<T>(c, text, params);

const managedCollectionId = async (storyId: string): Promise<string> =>
  (
    await queryOne<IdRow>(
      c,
      'select managed_collection_id as id from story where id = $1',
      [storyId],
    )
  ).id;

const refusePublication = (run: () => Promise<unknown>, code: string) =>
  assert.rejects(run, (error: unknown) => {
    assert.ok(error instanceof PublicationRefusal, String(error));
    assert.equal(error.code, code);
    return true;
  });

const settle = <T>(p: Promise<T>) =>
  p.then(
    (value) => ({ ok: true as const, value }),
    (error: unknown) => ({ ok: false as const, error }),
  );

const passageText = (storyId: string, publicationId: string) =>
  one<PassageTextRow>(
    `select p.passage_document_id as doc, p.passage_version_id as ver, p.collection_edition as ed
     from story_publication p where p.story_id = $1 and p.id = $2`,
    [storyId, publicationId],
  );

const firstDigest = (digests: readonly string[]) => {
  const digest = digests[0];
  assert.ok(digest !== undefined);
  return digest;
};

const releaseOpening = (text: string) => ({
  key: 'opening',
  version: '1.0.0',
  digest: createHash('sha256').update(text).digest('hex'),
  passage: { path: 'passages/0001.md', text },
  documents: [] as const,
  offeredIntentions: [
    { label: 'North', intent: 'Go north along the coast.' },
    { label: 'East', intent: 'Take the old pilgrim trail east.' },
    { label: 'Wait', intent: 'Watch the harbor until dusk.' },
  ],
});

// PROOF: Publication atomicity native (chain shape); Storage at publication (intentions on passages)
test('publishedChain records foundation sequence 1 and passage ordinals 1 and 2 with intentions only on passages', async () => {
  const ch = await publishedChain(fx);
  const pubs = await rows(
    `select sequence, kind, provenance, passage_ordinal, offered_intentions is not null as has_intentions
     from story_publication where story_id = $1 order by sequence`,
    [ch.storyId],
  );
  assert.deepEqual(
    pubs.map((r) => ({
      sequence: r.sequence,
      kind: r.kind,
      provenance: r.provenance,
      passage_ordinal: r.passage_ordinal,
      has_intentions: r.has_intentions,
    })),
    [
      {
        sequence: 1,
        kind: 'foundation',
        provenance: 'generated',
        passage_ordinal: null,
        has_intentions: false,
      },
      {
        sequence: 2,
        kind: 'passage',
        provenance: 'generated',
        passage_ordinal: 1,
        has_intentions: true,
      },
      {
        sequence: 3,
        kind: 'passage',
        provenance: 'generated',
        passage_ordinal: 2,
        has_intentions: true,
      },
    ],
  );
});

// PROOF: Publication atomicity native (replay before stale base)
test('a second publish with the same prepared value replays before a competing edition makes the base stale', async () => {
  const story = await seedHeldStory(fx);
  const h = await openManaged(fx, story);
  await sealFoundation(h, { 'lore/a.md': 'Alpha lore' });
  const prepared = await prepareOf(fx, h);
  const first = await publish(fx, h, { prepared });
  assert.equal(first.replayed, false);
  const currentEdition = (
    await one<EditionRow>(
      `select max(collection_edition)::int as edition from story_publication where story_id = $1`,
      [story.storyId],
    )
  ).edition;
  await competingEdition(fx, story.storyId, currentEdition);
  const second = await publish(fx, h, { prepared });
  assert.equal(second.replayed, true);
  assert.equal(second.publicationId, first.publicationId);
  assert.equal(
    (
      await one<CountRow>(
        'select count(*)::int as n from story_publication where story_id = $1',
        [story.storyId],
      )
    ).n,
    1,
  );
});

// PROOF: Publication atomicity native (stale base rolls back)
test('a first publication with a prepared edition whose base was superseded refuses stale-base and writes nothing', async () => {
  const story = await seedHeldStory(fx);
  const h = await openManaged(fx, story);
  await sealFoundation(h, { 'lore/a.md': 'Alpha lore' });
  const prepared = await prepareOf(fx, h);
  const baseEdition = storedProposal(await attemptRow(h)).baseEdition;
  await competingEdition(fx, story.storyId, baseEdition);
  const before = await writeCounts(fx, story.storyId);
  await refusePublication(() => publish(fx, h, { prepared }), 'stale-base');
  const after = await writeCounts(fx, story.storyId);
  assert.deepEqual(after, before);
  assert.equal(
    (
      await one<StatusRow>(
        'select status from story_play_attempt where id = $1',
        [h.attemptId],
      )
    ).status,
    'sealed',
  );
});

test('codec saturation leaves no partial publication or edition and the same identities publish afterwards', async () => {
  const story = await seedHeldStory(fx);
  const h = await openManaged(fx, story);
  await sealFoundation(h, { 'lore/big.md': 'A foundation body.' });
  const prepared = await prepareOf(fx, h);
  const before = await writeCounts(fx, story.storyId);
  // Never a PublicationRefusal: the typed transient error leaves both boundaries unconverted.
  const reading = codecBusyAt(
    fx.runtime,
    (method, query) =>
      method === 'execute' &&
      JSON.stringify(query).includes('story_play_content'),
  );
  await assert.rejects(
    preparePublication(reading.db, {
      attemptId: h.attemptId,
      userId: h.owner.userId,
    }),
    CodecBusyError,
  );
  // Raised after the managed edition and the publication row were written.
  const writing = codecBusyAt(
    fx.runtime,
    (method, table) =>
      method === 'insert' && table === storyPublicationDocument,
  );
  await assert.rejects(
    writing.db.transaction((tx) =>
      publishGenerated(tx, {
        attemptId: h.attemptId,
        executorRef: h.executorRef,
        prepared,
      }),
    ),
    CodecBusyError,
  );
  assert.deepEqual([reading.raised(), writing.raised()], [1, 1]);
  assert.deepEqual(await writeCounts(fx, story.storyId), before);
  assert.equal((await attemptRow(h)).status, 'sealed');
  const result = await publish(fx, h, { prepared });
  assert.equal(result.replayed, false);
  assert.equal((await attemptRow(h)).status, 'published');
});

// PROOF: Publication atomicity native (two concurrent publishers)
test('two concurrent publish calls for one sealed admission share one publication row', async () => {
  const story = await seedHeldStory(fx);
  const h = await openManaged(fx, story);
  await sealFoundation(h, { 'lore/a.md': 'Alpha lore' });
  const prepared = await prepareOf(fx, h);
  const [a, b] = await Promise.all([
    publish(fx, h, { prepared }),
    publish(fx, h, { prepared }),
  ]);
  assert.equal(a.publicationId, b.publicationId);
  assert.equal(
    (
      await one<CountRow>(
        'select count(*)::int as n from story_publication where story_id = $1',
        [story.storyId],
      )
    ).n,
    1,
  );
  assert.ok(a.replayed !== b.replayed);
  assert.ok(a.replayed || b.replayed);
});

// PROOF: Publication atomicity native; Storage at publication (erased before prepare)
test('erasing a sealed body before prepare refuses content-erased and leaves counts unchanged', async () => {
  const lore = 'Alpha lore';
  const story = await seedHeldStory(fx);
  const h = await openManaged(fx, story);
  await sealFoundation(h, { 'lore/a.md': lore });
  const before = await writeCounts(fx, story.storyId);
  await eraseContent(fx.runtime, story.storyId, sha256(lore));
  await refusePublication(() => prepareOf(fx, h), 'content-erased');
  await refusePublication(() => publish(fx, h), 'content-erased');
  assert.deepEqual(await writeCounts(fx, story.storyId), before);
  assert.equal(
    (
      await one<StatusRow>(
        'select status from story_play_attempt where id = $1',
        [h.attemptId],
      )
    ).status,
    'sealed',
  );
});

// PROOF: Storage at publication (erasure between prepare and commit)
test('erasure committed after prepare and before the publication transaction refuses content-erased', async () => {
  const story = await seedHeldStory(fx);
  const h = await openManaged(fx, story);
  await sealFoundation(h, { 'lore/a.md': 'Alpha lore' });
  const prepared = await prepareOf(fx, h);
  const before = await writeCounts(fx, story.storyId);
  const digest = firstDigest(prepared.digests);
  await eraseContent(fx.runtime, story.storyId, digest);
  await refusePublication(() => publish(fx, h, { prepared }), 'content-erased');
  const after = await writeCounts(fx, story.storyId);
  assert.deepEqual(after, before);
});

// PROOF: Storage at publication (publication racing eraseContent)
test('publish and eraseContent racing on one prepared digest either commits then erases or refuses cleanly', async () => {
  const story = await seedHeldStory(fx);
  const h = await openManaged(fx, story);
  await sealFoundation(h, { 'lore/a.md': 'Race lore' });
  const prepared = await prepareOf(fx, h);
  const digest = firstDigest(prepared.digests);
  const [pub, erase] = await Promise.all([
    settle(publish(fx, h, { prepared })),
    settle(eraseContent(fx.runtime, story.storyId, digest)),
  ]);
  assert.ok(erase.ok);
  if (pub.ok) {
    assert.equal(pub.value.replayed, false);
    assert.equal(
      (
        await one<CountRow>(
          'select count(*)::int as n from story_publication where story_id = $1',
          [story.storyId],
        )
      ).n,
      1,
    );
    const content = await one<ContentErasureRow>(
      'select erased_at is not null as erased, payload is null as no_payload from story_play_content where story_id = $1 and digest = $2',
      [story.storyId, digest],
    );
    assert.equal(content.erased, true);
    assert.equal(content.no_payload, true);
  } else {
    assert.ok(pub.error instanceof PublicationRefusal);
    assert.equal(pub.error.code, 'content-erased');
    const counts = await writeCounts(fx, story.storyId);
    assert.equal(counts.publications, 0);
    assert.equal(counts.collectionContent, 0);
  }
});

// PROOF: Publication atomicity native (foreign prepared story)
test('publishGenerated refuses foreign-admission when the prepared story or attempt does not match', async () => {
  const target = await seedHeldStory(fx);
  const other = await seedHeldStory(fx);
  const hOther = await openManaged(fx, other);
  await sealFoundation(hOther, { 'lore/a.md': 'Other lore' });
  const prepared = await prepareOf(fx, hOther);
  const pubCount = async (storyId: string) =>
    (
      await one<CountRow>(
        'select count(*)::int as n from story_publication where story_id = $1',
        [storyId],
      )
    ).n;
  const wrongStory = { ...prepared, storyId: target.storyId };
  await refusePublication(
    () =>
      fx.runtime.transaction((tx) =>
        publishGenerated(tx, {
          attemptId: hOther.attemptId,
          executorRef: hOther.executorRef,
          prepared: wrongStory,
        }),
      ),
    'foreign-collection',
  );
  assert.equal(await pubCount(target.storyId), 0);
  assert.equal(await pubCount(other.storyId), 0);
  const wrongAdmission = { ...prepared, admissionId: target.admissionId };
  await refusePublication(
    () =>
      fx.runtime.transaction((tx) =>
        publishGenerated(tx, {
          attemptId: hOther.attemptId,
          executorRef: hOther.executorRef,
          prepared: wrongAdmission,
        }),
      ),
    'foreign-admission',
  );
  assert.equal(await pubCount(target.storyId), 0);
  assert.equal(await pubCount(other.storyId), 0);
});

// PROOF: Prepared opening native
test('commitPreparedOpening publishes an authored opening at sequence 1 and replays', async () => {
  const admittedStory = await seedStory(fx, { purpose: 'prepared-opening' });
  const collectionId = await managedCollectionId(admittedStory.storyId);
  const release = releaseOpening('Once upon a bitter coast.');
  const first = await fx.runtime.transaction((tx) =>
    commitPreparedOpening(tx, {
      storyId: admittedStory.storyId,
      userId: alice.userId,
      admissionId: admittedStory.admissionId,
      collectionId,
      release,
    }),
  );
  assert.equal(first.replayed, false);
  assert.equal(first.sequence, 1);
  const row = await one<PublicationRow>(
    `select kind, provenance, passage_ordinal, attempt_id, offered_intentions
     from story_publication where id = $1`,
    [first.publicationId],
  );
  assert.deepEqual(
    {
      kind: row.kind,
      provenance: row.provenance,
      passage_ordinal: row.passage_ordinal,
      attempt_id: row.attempt_id,
      intentions: row.offered_intentions,
    },
    {
      kind: 'passage',
      provenance: 'authored',
      passage_ordinal: 1,
      attempt_id: null,
      intentions: release.offeredIntentions,
    },
  );
  assert.equal(
    (
      await one<CountRow>(
        'select count(*)::int as n from story_play_attempt where admission_id = $1',
        [admittedStory.admissionId],
      )
    ).n,
    0,
  );
  const second = await fx.runtime.transaction((tx) =>
    commitPreparedOpening(tx, {
      storyId: admittedStory.storyId,
      userId: alice.userId,
      admissionId: admittedStory.admissionId,
      collectionId,
      release,
    }),
  );
  assert.equal(second.replayed, true);
  assert.equal(second.publicationId, first.publicationId);
});

// PROOF: Prepared opening native (refusals)
test('commitPreparedOpening refuses invalid-release and has-attempt before writing a publication', async () => {
  const empty = await seedStory(fx, { purpose: 'prepared-opening' });
  const collectionId = await managedCollectionId(empty.storyId);
  const baseRelease = releaseOpening('Empty intentions refusal.');
  await refusePublication(
    () =>
      fx.runtime.transaction((tx) =>
        commitPreparedOpening(tx, {
          storyId: empty.storyId,
          userId: alice.userId,
          admissionId: empty.admissionId,
          collectionId,
          release: { ...baseRelease, offeredIntentions: [] },
        }),
      ),
    'invalid-release',
  );
  assert.equal(
    (
      await one<CountRow>(
        'select count(*)::int as n from story_publication where story_id = $1',
        [empty.storyId],
      )
    ).n,
    0,
  );

  const busy = await seedStory(fx, { purpose: 'prepared-opening' });
  await insertAttempt(c, busy.admissionId);
  const busyCollectionId = await managedCollectionId(busy.storyId);
  await refusePublication(
    () =>
      fx.runtime.transaction((tx) =>
        commitPreparedOpening(tx, {
          storyId: busy.storyId,
          userId: alice.userId,
          admissionId: busy.admissionId,
          collectionId: busyCollectionId,
          release: baseRelease,
        }),
      ),
    'has-attempt',
  );
  assert.equal(
    (
      await one<CountRow>(
        'select count(*)::int as n from story_publication where story_id = $1',
        [busy.storyId],
      )
    ).n,
    0,
  );
});

// PROOF: Storage at publication native
test('a generated publication stores collection bodies, search text, and authoritative retained drafts', async () => {
  const scratchBody = 'Scratch notes for the retainer.';
  const story = await seedHeldStory(fx);
  const h = await openManaged(fx, story);
  await h.mount('scratch').fs.writeFile('notes.md', scratchBody);
  await sealFoundation(
    h,
    { 'lore/a.md': 'Alpha lore for search.' },
    {
      privateRetain: ['/scratch/notes.md'],
    },
  );
  const result = await publish(fx, h);
  const collectionId = await managedCollectionId(story.storyId);
  const contentCount = (
    await one<CountRow>(
      'select count(*)::int as n from collection_content where collection_id = $1',
      [collectionId],
    )
  ).n;
  assert.ok(contentCount > 0);
  const loreBody = 'Alpha lore for search.';
  const searchHit = await rows<{ digest: string }>(
    `select t.digest from collection_search_text t
     join collection_content cc
       on cc.collection_id = t.collection_id and cc.digest = t.digest
     where cc.collection_id = $1 and position('Alpha lore for search' in t.text) > 0`,
    [collectionId],
  );
  assert.equal(searchHit.length, 1);
  const [searchRow] = searchHit;
  assert.ok(searchRow);
  assert.equal(searchRow.digest, sha256(loreBody));
  const draft = await one<RetainedDraftRow>(
    `select d.content_digest, c.class, c.erased_at
     from story_retained_draft d
     join story_play_content c on c.story_id = d.story_id and c.digest = d.content_digest
     where d.story_id = $1`,
    [story.storyId],
  );
  assert.equal(draft.content_digest, sha256(scratchBody));
  assert.equal(draft.class, 'authoritative');
  assert.equal(draft.erased_at, null);
  assert.ok(result.publicationId);
});

// PROOF: CAM-Q5 native
test('at-hand rows keep managed candidates after recordServed, omit scratch, and survive rename', async () => {
  const foundation = await publishedFoundation(fx, {
    'lore/base.md': 'Base lore.',
  });
  const h = await startOpeningStep(fx, foundation.storyId);
  await h
    .mount('candidate')
    .fs.writeFile('picked.md', 'A selected candidate file.');
  await h.mount('scratch').fs.writeFile('scratch.md', 'Scratch only.');
  const pickedId = await workingDocumentId(fx, h, 'candidate', 'picked.md');
  const scratchId = await workingDocumentId(fx, h, 'scratch', 'scratch.md');
  await recordServed(fx, h, [
    { scope: 'working:candidate', documentId: pickedId },
    { scope: 'working:scratch', documentId: scratchId },
  ]);
  // A search or grep hit, and an edit tool's internal read, are not reads of the writer.
  const hitId = (
    await one<{ document_id: string }>(
      `select document_id from collection_document_version
       where collection_id = $1 and path = 'lore/base.md' and to_edition is null`,
      [await managedCollectionId(foundation.storyId)],
    )
  ).document_id;
  for (const tool of ['grep', 'search_documents', 'edit_file']) {
    await recordServed(
      fx,
      h,
      [{ scope: 'working:candidate', documentId: hitId }],
      'ok',
      tool,
    );
  }
  await sealPassage(h, 'opening', {
    chapter: { path: 'chapter-1.md', text: 'Opening with served context.' },
    files: { 'picked.md': 'A selected candidate file.' },
  });
  const opening = await publish(fx, h);
  const atHand = await rows<{
    ordinal: number;
    scope: string;
    document_id: string;
  }>(
    `select ordinal, scope, document_id from story_publication_at_hand
     where publication_id = $1 order by ordinal`,
    [opening.publicationId],
  );
  assert.ok(atHand.length > 0);
  assert.ok(atHand.every((r) => r.ordinal < 20));
  assert.ok(
    atHand.some((r) => r.scope === 'managed' && r.document_id === pickedId),
  );
  assert.ok(!atHand.some((r) => r.document_id === scratchId));
  assert.ok(!atHand.some((r) => r.document_id === hitId));

  const stale = await seedHeldStory(fx);
  const staleH = await openManaged(fx, stale);
  await sealFoundation(staleH, { 'lore/a.md': 'Stale' });
  const stalePrepared = await prepareOf(fx, staleH);
  const staleBase = storedProposal(await attemptRow(staleH)).baseEdition;
  await competingEdition(fx, stale.storyId, staleBase);
  await refusePublication(
    () => publish(fx, staleH, { prepared: stalePrepared }),
    'stale-base',
  );
  assert.equal(
    (
      await one<CountRow>(
        `select count(*)::int as n from story_publication_at_hand a
         join story_publication p on p.id = a.publication_id where p.story_id = $1`,
        [stale.storyId],
      )
    ).n,
    0,
  );

  const renameStory = await seedHeldStory(fx);
  const renameH = await openManaged(fx, renameStory);
  await renameH.mount().fs.writeFile('note.md', 'Original title.');
  const originalId = await workingDocumentId(
    fx,
    renameH,
    'candidate',
    'note.md',
  );
  await renameH.mount().fs.moveFile('note.md', 'renamed.md');
  await sealFoundation(renameH, { 'renamed.md': 'Original title.' });
  await publish(fx, renameH);
  const h2 = await startOpeningStep(fx, renameStory.storyId);
  await h2.mount().fs.writeFile('renamed.md', 'Original title.');
  const keptId = await workingDocumentId(fx, h2, 'candidate', 'renamed.md');
  assert.equal(keptId, originalId);
  await h2.mount().fs.moveFile('renamed.md', 'final.md');
  await sealPassage(h2, 'opening', {
    chapter: { direct: 'Renamed passage body.' },
    files: { 'final.md': 'Original title.' },
  });
  const renamedPub = await publish(fx, h2);
  const kept = await rows(
    `select document_id from story_publication_document
     where publication_id = $1 and document_id = $2`,
    [renamedPub.publicationId, originalId],
  );
  assert.equal(kept.length, 1);
});

// PROOF: Archive and drafts native
test('archive reads label the chain, enforce membership, and keep released drafts readable', async () => {
  const scratchBody = 'Draft kept in the archive test.';
  const foundation = await publishedFoundation(fx, {
    'lore/a.md': 'Archive foundation.',
  });
  const storyId = foundation.storyId;
  const h = await startOpeningStep(fx, storyId);
  await h.mount('scratch').fs.writeFile('release-me.md', scratchBody);
  await sealPassage(h, 'opening', {
    chapter: { path: 'chapter-1.md', text: 'First archive passage.' },
    privateRetain: ['/scratch/release-me.md'],
  });
  const opening = await publish(fx, h);
  const draftId = (
    await one<IdRow>(
      'select id from story_retained_draft where story_id = $1 order by created_at_sequence',
      [storyId],
    )
  ).id;

  const h2 = await startDecisionStep(fx, storyId);
  await sealPassage(h2, 'continuation', {
    chapter: { path: 'chapter-2.md', text: 'Second archive passage.' },
    releaseDrafts: [draftId],
  });
  const continuation = await publish(fx, h2);

  await assert.rejects(
    readArchiveDocuments(fx.runtime, bob, { storyId }),
    AuthorityDenied,
  );

  const chain = await rows(
    `select sequence, kind, provenance, passage_ordinal
     from story_publication where story_id = $1 order by sequence`,
    [storyId],
  );
  assert.deepEqual(chain, [
    {
      sequence: 1,
      kind: 'foundation',
      provenance: 'generated',
      passage_ordinal: null,
    },
    {
      sequence: 2,
      kind: 'passage',
      provenance: 'generated',
      passage_ordinal: 1,
    },
    {
      sequence: 3,
      kind: 'passage',
      provenance: 'generated',
      passage_ordinal: 2,
    },
  ]);
  // The player sees the two passages with their exact text; the foundation is not one.
  const passages = await listPublications(fx.runtime, alice, { storyId });
  assert.ok(passages.kind === 'ok');
  assert.deepEqual(
    passages.publications.map((p) => [
      p.sequence,
      p.paragraphs.map((x) => x.text),
    ]),
    [
      [3, ['Second archive passage.']],
      [2, ['First archive passage.']],
    ],
  );

  // The documents are those of the named publication's edition, never a later one or a draft.
  const atOpening = await readArchiveDocuments(fx.runtime, alice, {
    storyId,
    publicationId: opening.publicationId,
  });
  assert.ok(atOpening.kind === 'ok');
  const paths = atOpening.items.map((d) => d.path);
  assert.ok(
    paths.some((path) => path.includes('chapter-1')),
    paths.join(),
  );
  assert.ok(
    !paths.some((path) => /chapter-2|release-me/.test(path)),
    paths.join(),
  );

  const { doc: documentId, ver: versionId } = await passageText(
    storyId,
    opening.publicationId,
  );
  const exact = await readArchiveDocument(fx.runtime, alice, {
    storyId,
    publicationId: opening.publicationId,
    documentId,
    versionId,
  });
  assert.ok(exact.kind === 'ok');
  assert.equal(exact.text, 'First archive passage.');

  const history = await readDocumentHistory(fx.runtime, alice, {
    storyId,
    publicationId: continuation.publicationId,
    documentId,
  });
  assert.ok(history.kind === 'ok');
  assert.ok(history.versions.some((v) => v.versionId === versionId));

  await addMember(fx, storyId, bob.userId, [false, true, false]);
  // A reader who may not play reads the archive.
  assert.equal(
    (await readArchiveDocuments(fx.runtime, bob, { storyId })).kind,
    'ok',
  );
  assert.equal(
    (await listPublications(fx.runtime, bob, { storyId })).kind,
    'ok',
  );

  const released = await one<ReleasedDraftRow>(
    'select released_at_sequence from story_retained_draft where id = $1',
    [draftId],
  );
  assert.ok(released.released_at_sequence !== null);
  assert.equal(
    (
      await one<CountRow>(
        'select count(*)::int as n from story_retained_draft where story_id = $1 and released_at_sequence is null',
        [storyId],
      )
    ).n,
    0,
  );
  const digest = sha256(scratchBody);
  const content = await one<ErasedAtRow>(
    'select erased_at from story_play_content where story_id = $1 and digest = $2',
    [storyId, digest],
  );
  assert.equal(content.erased_at, null);

  await withMigrator(fx, (client) =>
    client.query(
      'delete from story_member where story_id = $1 and user_id = $2',
      [storyId, bob.userId],
    ),
  );
  await assert.rejects(
    readArchiveDocuments(fx.runtime, bob, { storyId }),
    AuthorityDenied,
  );
});

// PROOF: Archive reads serialize with revocation (R1-10). Source only; native execution is group acceptance.
test('an archive read racing revocation either completes or is refused, and a later read is refused', async () => {
  const foundation = await publishedFoundation(fx, {
    'lore/a.md': 'Revocation race.',
  });
  const storyId = foundation.storyId;
  await addMember(fx, storyId, bob.userId, [false, true, false]);
  const reads = Array.from({ length: 8 }, () =>
    readArchiveDocuments(fx.runtime, bob, { storyId }).then(
      (result) => {
        assert.equal(result.kind, 'ok');
        return 'ok' as const;
      },
      (error: unknown) => {
        if (error instanceof AuthorityDenied) {
          return 'denied' as const;
        }
        throw error;
      },
    ),
  );
  await withMigrator(fx, (client) =>
    client.query(
      'delete from story_member where story_id = $1 and user_id = $2',
      [storyId, bob.userId],
    ),
  );
  const outcomes = await Promise.all(reads);
  assert.equal(outcomes.length, 8);
  await assert.rejects(
    readArchiveDocuments(fx.runtime, bob, { storyId }),
    AuthorityDenied,
  );
});

// PROOF: CAM-Q5 native (failed attempt writes no at-hand)
test('a failed_known attempt never writes story_publication_at_hand rows', async () => {
  const story = await seedHeldStory(fx);
  const h = await openManaged(fx, story);
  await sealFoundation(h, { 'lore/a.md': 'Never published lore.' });
  await setAttemptStatus(fx, h.attemptId, 'failed_known');
  assert.equal(
    (
      await one<CountRow>(
        `select count(*)::int as n from story_publication_at_hand a
         join story_publication p on p.id = a.publication_id
         where p.story_id = $1`,
        [story.storyId],
      )
    ).n,
    0,
  );
  assert.equal(
    (
      await one<StatusRow>(
        'select status from story_play_attempt where id = $1',
        [h.attemptId],
      )
    ).status,
    'failed_known',
  );
});

// PROOF: CAM-Q5 native (recency cap of 20)
test('a foundation selecting twenty-one candidate files caps story_publication_at_hand at twenty rows', async () => {
  const files = Object.fromEntries(
    Array.from({ length: 21 }, (_, i) => [
      `candidates/file-${String(i).padStart(2, '0')}.md`,
      `Candidate body ${String(i)}.`,
    ]),
  );
  const story = await seedHeldStory(fx);
  const h = await openManaged(fx, story);
  await sealFoundation(h, files);
  const result = await publish(fx, h);
  assert.equal(
    (
      await one<CountRow>(
        'select count(*)::int as n from story_publication_at_hand where publication_id = $1',
        [result.publicationId],
      )
    ).n,
    20,
  );
});
