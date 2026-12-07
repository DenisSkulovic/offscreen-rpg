// WVW-08 T06b part 3 native suite: publication bodies, storage, prepared opening, CAM-Q5
// at-hand, and archive reads. Requires DB_TEST_ADMIN_URL (disposable PostgreSQL only); serial.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { after, before, test } from 'node:test';
import { Client } from 'pg';
import { CodecBusyError } from '@offscreen/text-versioning';
import { AuthorityDenied } from '@offscreen/stories';
import {
  readArchive,
  readArchiveDocument,
  readArchiveEntry,
  readDocumentHistory,
} from '../../src/archive/read.js';
import { eraseContent } from '../../src/content/content.js';
import {
  preparePublication,
  PublicationRefusal,
} from '../../src/publication/prepare.js';
import { publishGenerated } from '../../src/publication/generated.js';
import { publishPreparedOpening } from '../../src/publication/prepared-opening.js';
import { attemptRow } from '../fixtures/seal.js';
import { codecBusyAt } from '../fixtures/codec.js';
import { storyPublicationDocument } from '../../src/db/tables.js';
import { provision, type StoryPlayFixture } from '../fixtures/postgres.js';
import { insertAttempt } from '../fixtures/publication.js';
import {
  addMember,
  admit,
  admitted,
  alice,
  bob,
  key,
  launchCommand,
  newProfile,
  setAttemptStatus,
  sha256,
  withMigrator,
} from '../fixtures/rows.js';
import {
  competingEdition,
  launchHeld,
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
} from '../fixtures/publish.js';

let fx: StoryPlayFixture;
let c: Client;

before(async () => {
  fx = await provision();
  c = new Client({ connectionString: fx.migratorUrl });
  await c.connect();
});

after(async () => {
  await c?.end().catch(() => undefined);
  await fx?.cleanup();
});

const rows = async (text: string, params: unknown[] = []) =>
  (await c.query(text, params)).rows;

const managedCollectionId = async (storyId: string): Promise<string> =>
  (
    await rows('select managed_collection_id as id from story where id = $1', [
      storyId,
    ])
  )[0]!.id as string;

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

const isPgConstraint = (error: unknown): boolean =>
  typeof error === 'object' &&
  error !== null &&
  'code' in error &&
  typeof (error as { code: string }).code === 'string' &&
  (error as { code: string }).code.startsWith('23');

const assertNoPgConstraint = (error: unknown, label: string) => {
  if (isPgConstraint(error))
    assert.fail(`${label} raised a PostgreSQL constraint error: ${String(error)}`);
};

const passageText = (storyId: string, publicationId: string) =>
  rows(
    `select p.passage_document_id as doc, p.passage_version_id as ver, p.collection_edition as ed
     from story_publication p where p.story_id = $1 and p.id = $2`,
    [storyId, publicationId],
  ).then((r) => r[0] as { doc: string; ver: string; ed: number });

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
  const story = await launchHeld(fx);
  const h = await openManaged(fx, story);
  await sealFoundation(h, { 'lore/a.md': 'Alpha lore' });
  const prepared = await prepareOf(fx, h);
  const first = await publish(fx, h, { prepared });
  assert.equal(first.replayed, false);
  const currentEdition = (
    await rows(
      `select max(collection_edition)::int as edition from story_publication where story_id = $1`,
      [story.storyId],
    )
  )[0]!.edition as number;
  await competingEdition(fx, story.storyId, currentEdition);
  const second = await publish(fx, h, { prepared });
  assert.equal(second.replayed, true);
  assert.equal(second.publicationId, first.publicationId);
  assert.equal(
    (await rows('select count(*)::int as n from story_publication where story_id = $1', [
      story.storyId,
    ]))[0]!.n,
    1,
  );
});

// PROOF: Publication atomicity native (stale base rolls back)
test('a first publication with a prepared edition whose base was superseded refuses stale-base and writes nothing', async () => {
  const story = await launchHeld(fx);
  const h = await openManaged(fx, story);
  await sealFoundation(h, { 'lore/a.md': 'Alpha lore' });
  const prepared = await prepareOf(fx, h);
  const baseEdition = (
    (await attemptRow(h)).sealed_proposal as { baseEdition: number }
  ).baseEdition;
  await competingEdition(fx, story.storyId, baseEdition);
  const before = await writeCounts(fx, story.storyId);
  await refusePublication(() => publish(fx, h, { prepared }), 'stale-base');
  const after = await writeCounts(fx, story.storyId);
  assert.deepEqual(after, before);
  assert.equal(
    (await rows('select status from story_play_attempt where id = $1', [h.attemptId]))[0]!
      .status,
    'sealed',
  );
});

test('codec saturation leaves no partial publication or edition and the same identities publish afterwards', async () => {
  const story = await launchHeld(fx);
  const h = await openManaged(fx, story);
  await sealFoundation(h, { 'lore/big.md': 'A foundation body.' });
  const prepared = await prepareOf(fx, h);
  const before = await writeCounts(fx, story.storyId);
  // Never a PublicationRefusal: the typed transient error leaves both boundaries unconverted.
  const reading = codecBusyAt(
    fx.runtime,
    (method, query) =>
      method === 'execute' && JSON.stringify(query).includes('story_play_content'),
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
    (method, table) => method === 'insert' && table === storyPublicationDocument,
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
  const story = await launchHeld(fx);
  const h = await openManaged(fx, story);
  await sealFoundation(h, { 'lore/a.md': 'Alpha lore' });
  const prepared = await prepareOf(fx, h);
  const [a, b] = await Promise.all([
    publish(fx, h, { prepared }),
    publish(fx, h, { prepared }),
  ]);
  assert.equal(a.publicationId, b.publicationId);
  assert.equal(
    (await rows('select count(*)::int as n from story_publication where story_id = $1', [
      story.storyId,
    ]))[0]!.n,
    1,
  );
  assert.ok(a.replayed !== b.replayed);
  assert.ok(a.replayed || b.replayed);
});

// PROOF: Publication atomicity native; Storage at publication (erased before prepare)
test('erasing a sealed body before prepare refuses content-erased and leaves counts unchanged', async () => {
  const lore = 'Alpha lore';
  const story = await launchHeld(fx);
  const h = await openManaged(fx, story);
  await sealFoundation(h, { 'lore/a.md': lore });
  const before = await writeCounts(fx, story.storyId);
  await eraseContent(fx.runtime, story.storyId, sha256(lore));
  await refusePublication(() => prepareOf(fx, h), 'content-erased');
  await refusePublication(() => publish(fx, h), 'content-erased');
  assert.deepEqual(await writeCounts(fx, story.storyId), before);
  assert.equal(
    (await rows('select status from story_play_attempt where id = $1', [h.attemptId]))[0]!
      .status,
    'sealed',
  );
});

// PROOF: Storage at publication (erasure between prepare and commit)
test('erasure committed after prepare and before the publication transaction refuses content-erased', async () => {
  const story = await launchHeld(fx);
  const h = await openManaged(fx, story);
  await sealFoundation(h, { 'lore/a.md': 'Alpha lore' });
  const prepared = await prepareOf(fx, h);
  const before = await writeCounts(fx, story.storyId);
  const digest = prepared.digests[0]!;
  await eraseContent(fx.runtime, story.storyId, digest);
  await refusePublication(() => publish(fx, h, { prepared }), 'content-erased');
  const after = await writeCounts(fx, story.storyId);
  assert.deepEqual(after, before);
});

// PROOF: Storage at publication (publication racing eraseContent)
test('publish and eraseContent racing on one prepared digest either commits then erases or refuses cleanly', async () => {
  const story = await launchHeld(fx);
  const h = await openManaged(fx, story);
  await sealFoundation(h, { 'lore/a.md': 'Race lore' });
  const prepared = await prepareOf(fx, h);
  const digest = prepared.digests[0]!;
  const [pub, erase] = await Promise.all([
    settle(publish(fx, h, { prepared })),
    settle(eraseContent(fx.runtime, story.storyId, digest)),
  ]);
  assert.ok(erase.ok);
  if (pub.ok) {
    assert.equal(pub.value.replayed, false);
    assert.equal(
      (
        await rows(
          'select count(*)::int as n from story_publication where story_id = $1',
          [story.storyId],
        )
      )[0]!.n,
      1,
    );
    const content = (
      await rows(
        'select erased_at is not null as erased, payload is null as no_payload from story_play_content where story_id = $1 and digest = $2',
        [story.storyId, digest],
      )
    )[0]!;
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
  const target = await launchHeld(fx);
  const other = await launchHeld(fx);
  const hOther = await openManaged(fx, other);
  await sealFoundation(hOther, { 'lore/a.md': 'Other lore' });
  const prepared = await prepareOf(fx, hOther);
  const pubCount = async (storyId: string) =>
    (
      await rows('select count(*)::int as n from story_publication where story_id = $1', [
        storyId,
      ])
    )[0]!.n as number;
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
test('publishPreparedOpening publishes an authored opening at sequence 1 and replays', async () => {
  const pin = await newProfile(fx.runtime, alice.userId);
  const admittedStory = await admitted(
    fx.runtime,
    launchCommand(alice, pin, {
      purpose: 'prepared-opening',
      openingPolicy: undefined,
    }),
  );
  const collectionId = await managedCollectionId(admittedStory.storyId);
  const release = releaseOpening('Once upon a bitter coast.');
  const first = await fx.runtime.transaction((tx) =>
    publishPreparedOpening(tx, {
      storyId: admittedStory.storyId,
      userId: alice.userId,
      admissionId: admittedStory.admissionId,
      collectionId,
      release,
    }),
  );
  assert.equal(first.replayed, false);
  assert.equal(first.sequence, 1);
  const row = (
    await rows(
      `select kind, provenance, passage_ordinal, attempt_id, offered_intentions
       from story_publication where id = $1`,
      [first.publicationId],
    )
  )[0]!;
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
      await rows('select count(*)::int as n from story_play_attempt where admission_id = $1', [
        admittedStory.admissionId,
      ])
    )[0]!.n,
    0,
  );
  const second = await fx.runtime.transaction((tx) =>
    publishPreparedOpening(tx, {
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
test('publishPreparedOpening refuses invalid-release and has-attempt before writing a publication', async () => {
  const pin = await newProfile(fx.runtime, alice.userId);
  const empty = await admitted(
    fx.runtime,
    launchCommand(alice, pin, {
      purpose: 'prepared-opening',
      openingPolicy: undefined,
    }),
  );
  const collectionId = await managedCollectionId(empty.storyId);
  const baseRelease = releaseOpening('Empty intentions refusal.');
  await refusePublication(
    () =>
      fx.runtime.transaction((tx) =>
        publishPreparedOpening(tx, {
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
      await rows('select count(*)::int as n from story_publication where story_id = $1', [
        empty.storyId,
      ])
    )[0]!.n,
    0,
  );

  const busy = await admitted(
    fx.runtime,
    launchCommand(alice, pin, {
      purpose: 'prepared-opening',
      openingPolicy: undefined,
    }),
  );
  await insertAttempt(c, busy.admissionId);
  const busyCollectionId = await managedCollectionId(busy.storyId);
  await refusePublication(
    () =>
      fx.runtime.transaction((tx) =>
        publishPreparedOpening(tx, {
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
      await rows('select count(*)::int as n from story_publication where story_id = $1', [
        busy.storyId,
      ])
    )[0]!.n,
    0,
  );
});

// PROOF: Storage at publication native
test('a generated publication stores collection bodies, search text, and authoritative retained drafts', async () => {
  const scratchBody = 'Scratch notes for the retainer.';
  const story = await launchHeld(fx);
  const h = await openManaged(fx, story);
  await h.mount('scratch').fs.writeFile('notes.md', scratchBody);
  await sealFoundation(h, { 'lore/a.md': 'Alpha lore for search.' }, {
    privateRetain: ['/scratch/notes.md'],
  });
  const result = await publish(fx, h);
  const collectionId = await managedCollectionId(story.storyId);
  const contentRows = await rows(
    'select count(*)::int as n from collection_content where collection_id = $1',
    [collectionId],
  );
  assert.ok(contentRows[0]!.n > 0);
  const loreBody = 'Alpha lore for search.';
  const searchHit = await rows(
    `select t.digest from collection_search_text t
     join collection_content cc
       on cc.collection_id = t.collection_id and cc.digest = t.digest
     where cc.collection_id = $1 and position('Alpha lore for search' in t.text) > 0`,
    [collectionId],
  );
  assert.equal(searchHit.length, 1);
  assert.equal(searchHit[0]!.digest, sha256(loreBody));
  const draft = (
    await rows(
      `select d.content_digest, c.class, c.erased_at
       from story_retained_draft d
       join story_play_content c on c.story_id = d.story_id and c.digest = d.content_digest
       where d.story_id = $1`,
      [story.storyId],
    )
  )[0]!;
  assert.equal(draft.content_digest, sha256(scratchBody));
  assert.equal(draft.class, 'authoritative');
  assert.equal(draft.erased_at, null);
  assert.ok(result.publicationId);
});

// PROOF: CAM-Q5 native
test('at-hand rows keep managed candidates after recordServed, omit scratch, and survive rename', async () => {
  const foundation = await publishedFoundation(fx, { 'lore/base.md': 'Base lore.' });
  const h = await startOpeningStep(fx, foundation.storyId);
  await h.mount('candidate').fs.writeFile('picked.md', 'A selected candidate file.');
  await h.mount('scratch').fs.writeFile('scratch.md', 'Scratch only.');
  const pickedId = await workingDocumentId(fx, h, 'candidate', 'picked.md');
  const scratchId = await workingDocumentId(fx, h, 'scratch', 'scratch.md');
  await recordServed(fx, h, [
    { scope: 'working:candidate', documentId: pickedId },
    { scope: 'working:scratch', documentId: scratchId },
  ]);
  // A search or grep hit, and an edit tool's internal read, are not reads of the writer.
  const hitId = (
    await rows(
      `select document_id from collection_document_version
       where collection_id = $1 and path = 'lore/base.md' and to_edition is null`,
      [await managedCollectionId(foundation.storyId)],
    )
  )[0]!.document_id as string;
  for (const tool of ['grep', 'search_documents', 'edit_file'])
    await recordServed(
      fx,
      h,
      [{ scope: 'working:candidate', documentId: hitId }],
      'ok',
      tool,
    );
  await sealPassage(h, 'opening', {
    chapter: { path: 'chapter-1.md', text: 'Opening with served context.' },
    files: { 'picked.md': 'A selected candidate file.' },
  });
  const opening = await publish(fx, h);
  const atHand = await rows(
    `select ordinal, scope, document_id from story_publication_at_hand
     where publication_id = $1 order by ordinal`,
    [opening.publicationId],
  );
  assert.ok(atHand.length > 0);
  assert.ok(atHand.every((r) => r.ordinal < 20));
  assert.ok(atHand.some((r) => r.scope === 'managed' && r.document_id === pickedId));
  assert.ok(!atHand.some((r) => r.document_id === scratchId));
  assert.ok(!atHand.some((r) => r.document_id === hitId));

  const stale = await launchHeld(fx);
  const staleH = await openManaged(fx, stale);
  await sealFoundation(staleH, { 'lore/a.md': 'Stale' });
  const stalePrepared = await prepareOf(fx, staleH);
  const staleBase = (
    (await attemptRow(staleH)).sealed_proposal as { baseEdition: number }
  ).baseEdition;
  await competingEdition(fx, stale.storyId, staleBase);
  await refusePublication(() => publish(fx, staleH, { prepared: stalePrepared }), 'stale-base');
  assert.equal(
    (
      await rows(
        `select count(*)::int as n from story_publication_at_hand a
         join story_publication p on p.id = a.publication_id where p.story_id = $1`,
        [stale.storyId],
      )
    )[0]!.n,
    0,
  );

  const renameStory = await launchHeld(fx);
  const renameH = await openManaged(fx, renameStory);
  await renameH.mount().fs.writeFile('note.md', 'Original title.');
  const originalId = await workingDocumentId(fx, renameH, 'candidate', 'note.md');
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
  const foundation = await publishedFoundation(fx, { 'lore/a.md': 'Archive foundation.' });
  const storyId = foundation.storyId;
  const h = await startOpeningStep(fx, storyId);
  await h.mount('scratch').fs.writeFile('release-me.md', scratchBody);
  await sealPassage(h, 'opening', {
    chapter: { path: 'chapter-1.md', text: 'First archive passage.' },
    privateRetain: ['/scratch/release-me.md'],
  });
  const opening = await publish(fx, h);
  const draftId = (
    await rows('select id from story_retained_draft where story_id = $1 order by created_at_sequence', [
      storyId,
    ])
  )[0]!.id as string;

  const h2 = await startDecisionStep(fx, storyId, opening.publicationId, 0);
  await sealPassage(h2, 'continuation', {
    chapter: { path: 'chapter-2.md', text: 'Second archive passage.' },
    releaseDrafts: [draftId],
  });
  const continuation = await publish(fx, h2);

  await assert.rejects(
    readArchive(fx.runtime, bob, { storyId }),
    AuthorityDenied,
  );

  const aliceChain = await readArchive(fx.runtime, alice, { storyId });
  assert.equal(aliceChain.kind, 'ok');
  if (aliceChain.kind !== 'ok') throw new Error('unreachable');
  assert.deepEqual(
    aliceChain.publications.map((p) => ({
      sequence: p.sequence,
      kind: p.kind,
      provenance: p.provenance,
      passageOrdinal: p.passageOrdinal,
    })),
    [
      { sequence: 1, kind: 'foundation', provenance: 'generated', passageOrdinal: null },
      { sequence: 2, kind: 'passage', provenance: 'generated', passageOrdinal: 1 },
      { sequence: 3, kind: 'passage', provenance: 'generated', passageOrdinal: 2 },
    ],
  );

  const entry = await readArchiveEntry(fx.runtime, alice, { storyId, sequence: 2 });
  assert.equal(entry.kind, 'ok');
  if (entry.kind !== 'ok') throw new Error('unreachable');
  assert.equal(entry.publication.passage?.text, 'First archive passage.');
  const doc = entry.documents.find((d) => d.path.includes('chapter-1'));
  assert.ok(doc);

  const { doc: documentId, ver: versionId } = await passageText(storyId, opening.publicationId);
  const exact = await readArchiveDocument(fx.runtime, alice, {
    storyId,
    publicationId: opening.publicationId,
    documentId,
    versionId,
  });
  assert.equal(exact.kind, 'ok');
  if (exact.kind !== 'ok') throw new Error('unreachable');
  assert.equal(exact.text, 'First archive passage.');

  const history = await readDocumentHistory(fx.runtime, alice, {
    storyId,
    publicationId: continuation.publicationId,
    documentId,
  });
  assert.equal(history.kind, 'ok');
  if (history.kind !== 'ok') throw new Error('unreachable');
  assert.ok(history.versions.some((v) => v.versionId === versionId));

  await addMember(fx, storyId, bob.userId, [false, true, false]);
  const bobChain = await readArchive(fx.runtime, bob, { storyId, limit: 5 });
  assert.equal(bobChain.kind, 'ok');

  const released = (
    await rows(
      'select released_at_sequence from story_retained_draft where id = $1',
      [draftId],
    )
  )[0]!;
  assert.ok(released.released_at_sequence !== null);
  assert.equal(
    (
      await rows(
        'select count(*)::int as n from story_retained_draft where story_id = $1 and released_at_sequence is null',
        [storyId],
      )
    )[0]!.n,
    0,
  );
  const digest = sha256(scratchBody);
  const content = (
    await rows(
      'select erased_at from story_play_content where story_id = $1 and digest = $2',
      [storyId, digest],
    )
  )[0]!;
  assert.equal(content.erased_at, null);

  await withMigrator(fx, (client) =>
    client.query('delete from story_member where story_id = $1 and user_id = $2', [
      storyId,
      bob.userId,
    ]),
  );
  await assert.rejects(
    readArchive(fx.runtime, bob, { storyId }),
    AuthorityDenied,
  );
});

// PROOF: Archive reads serialize with revocation (R1-10). Source only; native execution is group acceptance.
test('an archive read racing revocation either completes or is refused, and a later read is refused', async () => {
  const foundation = await publishedFoundation(fx, { 'lore/a.md': 'Revocation race.' });
  const storyId = foundation.storyId;
  await addMember(fx, storyId, bob.userId, [false, true, false]);
  const reads = Array.from({ length: 8 }, () =>
    readArchive(fx.runtime, bob, { storyId }).then(
      (result) => {
        assert.equal(result.kind, 'ok');
        return 'ok' as const;
      },
      (error: unknown) => {
        if (error instanceof AuthorityDenied) return 'denied' as const;
        throw error;
      },
    ),
  );
  await withMigrator(fx, (client) =>
    client.query('delete from story_member where story_id = $1 and user_id = $2', [
      storyId,
      bob.userId,
    ]),
  );
  const outcomes = await Promise.all(reads);
  assert.ok(outcomes.every((outcome) => outcome === 'ok' || outcome === 'denied'));
  await assert.rejects(readArchive(fx.runtime, bob, { storyId }), AuthorityDenied);
});

// PROOF: Publication atomicity native (decision admission racing publication of its base)
test('a decision admission racing the publication of its continuation base ends cleanly without constraint errors', async () => {
  const foundation = await publishedFoundation(fx, { 'lore/base.md': 'Base for race.' });
  const storyId = foundation.storyId;
  const hOpen = await startOpeningStep(fx, storyId);
  await sealPassage(hOpen, 'opening', {
    chapter: { path: 'chapter-1.md', text: 'Opening head for the race.' },
    intentions: [
      { label: 'Go', intent: 'Continue the story.' },
      { label: 'Wait', intent: 'Pause at the crossing.' },
      { label: 'Turn', intent: 'Take the back path.' },
    ],
  });
  const opening = await publish(fx, hOpen);
  const hCont = await startDecisionStep(fx, storyId, opening.publicationId, 0);
  await sealPassage(hCont, 'continuation', {
    chapter: { path: 'chapter-2.md', text: 'Continuation body for the race.' },
  });
  const prepared = await prepareOf(fx, hCont);
  const decisionCmd = {
    kind: 'decision' as const,
    actor: alice,
    commandKey: key(),
    storyId,
    expectedPublicationId: opening.publicationId,
    optionOrdinal: 0,
    terms: {},
    texts: {},
  };
  const [pub, decision] = await Promise.all([
    settle(publish(fx, hCont, { prepared })),
    settle(admit(fx.runtime, decisionCmd)),
  ]);
  if (pub.ok) {
    assert.equal(typeof pub.value.publicationId, 'string');
    assert.equal(typeof pub.value.sequence, 'number');
  } else {
    assertNoPgConstraint(pub.error, 'publication');
    assert.ok(pub.error instanceof PublicationRefusal, String(pub.error));
  }
  if (!decision.ok) {
    assertNoPgConstraint(decision.error, 'decision admission');
    throw decision.error;
  }
  const d = decision.value;
  if (d.kind === 'admitted' || d.kind === 'replayed') {
    const admissionId = d.admissionId;
    const base = (
      await rows(
        `select p.id
         from story_play_admission a
         join story_publication p
           on p.story_id = a.story_id and p.sequence = a.base_sequence
         where a.id = $1`,
        [admissionId],
      )
    )[0]!.id as string;
    const allowedHeads = [opening.publicationId];
    if (pub.ok) allowedHeads.push(pub.value.publicationId);
    assert.ok(allowedHeads.includes(base), JSON.stringify({ base, allowedHeads }));
  } else if (d.kind === 'refused') {
    assert.ok(
      ['stale-head', 'slot-taken', 'option-not-offered', 'wrong-head'].includes(
        d.reason,
      ),
      JSON.stringify(d),
    );
  } else if (d.kind === 'not-available' || d.kind === 'operation-conflict') {
    // clean non-admission outcomes allowed by the admission body
  } else {
    assert.fail(`unexpected decision result: ${JSON.stringify(d)}`);
  }
  const duplicateSequences = await rows(
    `select sequence, count(*)::int as n from story_publication
     where story_id = $1 group by sequence having count(*) > 1`,
    [storyId],
  );
  assert.deepEqual(duplicateSequences, []);
});

// PROOF: CAM-Q5 native (failed attempt writes no at-hand)
test('a failed_known attempt never writes story_publication_at_hand rows', async () => {
  const story = await launchHeld(fx);
  const h = await openManaged(fx, story);
  await sealFoundation(h, { 'lore/a.md': 'Never published lore.' });
  await setAttemptStatus(fx, h.attemptId, 'failed_known');
  const atHand = await rows(
    `select count(*)::int as n from story_publication_at_hand a
     join story_publication p on p.id = a.publication_id
     where p.story_id = $1`,
    [story.storyId],
  );
  assert.equal(atHand[0]!.n, 0);
  assert.equal(
    (await rows('select status from story_play_attempt where id = $1', [h.attemptId]))[0]!
      .status,
    'failed_known',
  );
});

// PROOF: CAM-Q5 native (recency cap of 20)
test('a foundation selecting twenty-one candidate files caps story_publication_at_hand at twenty rows', async () => {
  const files = Object.fromEntries(
    Array.from({ length: 21 }, (_, i) => [
      `candidates/file-${String(i).padStart(2, '0')}.md`,
      `Candidate body ${i}.`,
    ]),
  );
  const story = await launchHeld(fx);
  const h = await openManaged(fx, story);
  await sealFoundation(h, files);
  const result = await publish(fx, h);
  const atHand = await rows(
    'select count(*)::int as n from story_publication_at_hand where publication_id = $1',
    [result.publicationId],
  );
  assert.equal(atHand[0]!.n, 20);
});