// W6-03 G02: the verified production opening. Requires DB_TEST_ADMIN_URL (disposable
// PostgreSQL only); serial.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, test } from 'node:test';
import { Client } from 'pg';
import type { StarterPin, StarterRelease } from '@offscreen/content-packages';
import {
  commitManagedEdition,
  prepareManagedEdition,
} from '@offscreen/document-collections';
import { createStoryInTransaction } from '@offscreen/stories';
import {
  publishPreparedOpening,
  readArchiveDocument,
  readArchiveDocuments,
} from '../../src/index.js';
import { PublicationRefusal } from '../../src/publication/prepare.js';
import { provision, type StoryPlayFixture } from '../fixtures/postgres.js';
import { insertAttempt } from '../fixtures/publication.js';
import {
  alice,
  bob,
  newProfile,
  queryOne,
  queryRows,
  seedStory,
} from '../fixtures/rows.js';
import {
  TAMPERED_TEXT,
  altered,
  bell,
  bellText,
  delistedRelease,
} from '../fixtures/starter.js';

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

interface TableCountsRow extends Record<string, unknown> {
  stories: number;
  admissions: number;
  publications: number;
  versions: number;
  attempts: number;
}

interface OpeningPublicationRow extends Record<string, unknown> {
  id: string;
  collection_edition: number;
  passage_document_id: string;
  passage_version_id: string;
}

interface PreparedOpeningPublicationRow extends Record<string, unknown> {
  kind: string;
  provenance: string;
  passage_ordinal: number;
  attempt_id: string | null;
  offered_intentions: unknown;
  prepared_release_key: string;
  prepared_release_version: string;
  prepared_release_digest: string;
}

interface UsageNoneRow extends Record<string, unknown> {
  attempts: number;
  operations: number;
  dispatches: number;
  settlements: number;
  accounts: number;
}

interface CountRow extends Record<string, unknown> {
  n: number;
}

interface CorpusVersionRow extends Record<string, unknown> {
  document_id: string;
  version_id: string;
  from_edition: number;
  to_edition: number | null;
  path: string;
}

interface PathRow extends Record<string, unknown> {
  path: string;
}

const rows = <T extends Record<string, unknown>>(
  text: string,
  params: unknown[] = [],
) => queryRows<T>(admin, text, params);

const oneRow = <T extends Record<string, unknown>>(
  text: string,
  params: unknown[] = [],
) => queryOne<T>(admin, text, params);

async function collectionOf(storyId: string): Promise<string> {
  return (
    await oneRow<IdRow>(
      'select managed_collection_id as id from story where id = $1',
      [storyId],
    )
  ).id;
}

interface Target {
  storyId: string;
  userId: string;
  admissionId: string;
  collectionId: string;
}

/** A seeded base-0 prepared-opening admission: no attempt and nothing published. */
async function preparedLaunch(): Promise<Target> {
  const a = await seedStory(fx, { purpose: 'prepared-opening' });
  return {
    storyId: a.storyId,
    userId: alice.userId,
    admissionId: a.admissionId,
    collectionId: await collectionOf(a.storyId),
  };
}

const publish = (
  target: Target,
  over: Partial<{ pin: StarterPin; release: StarterRelease }> = {},
) =>
  fx.runtime.transaction((tx) =>
    publishPreparedOpening(tx, { ...target, pin, release, ...over }),
  );

function counts(): Promise<TableCountsRow> {
  return oneRow<TableCountsRow>(
    `select (select count(*)::int from story) as stories,
            (select count(*)::int from story_play_admission) as admissions,
            (select count(*)::int from story_publication) as publications,
            (select count(*)::int from collection_document_version) as versions,
            (select count(*)::int from story_play_attempt) as attempts`,
  );
}

const refusal = (code: string) => (error: unknown) => {
  assert.ok(error instanceof PublicationRefusal, String(error));
  assert.equal(error.code, code);
  return true;
};

/** The opening publication (sequence 1) and the exact documents of its edition. */
async function documentsOf(storyId: string) {
  const publication = await oneRow<OpeningPublicationRow>(
    `select id, collection_edition, passage_document_id, passage_version_id
     from story_publication where story_id = $1 and sequence = 1`,
    [storyId],
  );
  const listed = await readArchiveDocuments(fx.runtime, alice, {
    storyId,
    publicationId: publication.id,
  });
  assert.ok(listed.kind === 'ok');
  assert.equal(listed.edition, publication.collection_edition);
  const textOf = async (documentId: string, versionId: string) => {
    const read = await readArchiveDocument(fx.runtime, alice, {
      storyId,
      publicationId: publication.id,
      documentId,
      versionId,
    });
    assert.ok(read.kind === 'ok');
    return read.text;
  };
  const bodies = new Map<string, string>();
  for (const d of listed.items) {
    bodies.set(d.documentId, await textOf(d.documentId, d.versionId));
  }
  return {
    publicationId: publication.id,
    edition: listed.edition,
    documents: listed.items,
    passage: await textOf(
      publication.passage_document_id,
      publication.passage_version_id,
    ),
    bodies,
  };
}

test('the Bell opening publishes into a prepared-origin story with no attempt or Usage record', async () => {
  // Stories records the origin; W6-06 will pass it inside the launch transaction.
  const template = await preparedLaunch();
  const found = release.resolveExperience(pin);
  assert.ok(found.status === 'ok');
  const held = found.value;
  const created = await fx.runtime.transaction(async (tx) =>
    createStoryInTransaction(
      tx,
      alice,
      {
        operationId: randomUUID(),
        title: held.title,
        profile: await newProfile(fx.runtime, alice.userId),
        direction: held.start.text,
        references: [],
        creativeSettings: {
          overrides: {},
          invention: held.recommendedInvention,
          inventionPreset: 'custom',
        },
      },
      {
        kind: 'prepared',
        pin,
        inventionCeiling: held.inventionMaximum,
        releaseInvention: held.recommendedInvention,
        releasePreset: held.inventionPreset,
        locks: [...held.locks],
      },
    ),
  );
  assert.ok(created.kind === 'created', JSON.stringify(created));
  const admissionId = randomUUID();
  await admin.query(
    `insert into story_play_admission
       (id, story_id, purpose, base_sequence, base_kind, chosen_option_ordinal, member_id, configuration_revision, intent, execution_mode)
     select $1, $2, 'prepared-opening', 0, null, null,
            (select id from story_member where story_id = $2), 1, intent, 'scripted'
       from story_play_admission where id = $3`,
    [admissionId, created.storyId, template.admissionId],
  );
  const target = {
    storyId: created.storyId,
    userId: alice.userId,
    admissionId,
    collectionId: await collectionOf(created.storyId),
  };

  const first = await publish(target);
  assert.deepEqual([first.sequence, first.replayed], [1, false]);
  const row = await oneRow<PreparedOpeningPublicationRow>(
    `select kind, provenance, passage_ordinal, attempt_id, offered_intentions,
            prepared_release_key, prepared_release_version, prepared_release_digest
     from story_publication where story_id = $1`,
    [target.storyId],
  );
  assert.deepEqual(row, {
    kind: 'passage',
    provenance: 'authored',
    passage_ordinal: 1,
    attempt_id: null,
    offered_intentions: held.opening.offeredIntentions.map(
      ({ label, text }) => ({ label, intent: text }),
    ),
    prepared_release_key: pin.key,
    prepared_release_version: '1',
    prepared_release_digest: pin.digest,
  });
  const { passage, bodies } = await documentsOf(target.storyId);
  assert.equal(passage, bellText('opening.md'));
  assert.deepEqual(
    [...bodies.values()].sort(),
    [
      'opening.md',
      'documents/larkwater.md',
      'documents/the-bell-custom.md',
      'documents/caretaker.md',
    ]
      .map(bellText)
      .sort(),
  );
  const none = await oneRow<UsageNoneRow>(
    `select (select count(*)::int from story_play_attempt where admission_id = $1) as attempts,
            (select count(*)::int from usage_operation) as operations,
            (select count(*)::int from usage_attempt) as dispatches,
            (select count(*)::int from usage_settlement) as settlements,
            (select count(*)::int from usage_account) as accounts`,
    [admissionId],
  );
  // No financial operation, provider call or settlement exists.
  assert.deepEqual(none, {
    attempts: 0,
    operations: 0,
    dispatches: 0,
    settlements: 0,
    accounts: 0,
  });
});

test('replay and two concurrent calls give one publication', async () => {
  const target = await preparedLaunch();
  const [a, b] = await Promise.all([publish(target), publish(target)]);
  assert.equal(a.publicationId, b.publicationId);
  assert.deepEqual([a.replayed, b.replayed].sort(), [false, true]);
  assert.deepEqual(await publish(target), { ...a, replayed: true });
  const { n } = await oneRow<CountRow>(
    'select count(*)::int as n from story_publication where story_id = $1',
    [target.storyId],
  );
  assert.equal(n, 1);
});

test('two launches have independent publications, editions and documents', async () => {
  const one = await preparedLaunch();
  const two = await preparedLaunch();
  await publish(one);
  await publish(two);
  assert.notEqual(one.collectionId, two.collectionId);
  const a = await documentsOf(one.storyId);
  const b = await documentsOf(two.storyId);
  assert.notEqual(a.publicationId, b.publicationId);
  assert.equal(a.bodies.size, 4);
  for (const id of a.bodies.keys()) {
    assert.equal(b.bodies.has(id), false);
  }

  // An edit in one story's corpus changes nothing in the other.
  const corpus = (collectionId: string) =>
    rows<CorpusVersionRow>(
      `select document_id, version_id, from_edition, to_edition, path
       from collection_document_version
       where collection_id = $1 order by document_id, from_edition`,
      [collectionId],
    );
  const [mineBefore, otherBefore] = [
    await corpus(one.collectionId),
    await corpus(two.collectionId),
  ];
  const firstBody = [...a.bodies][0];
  assert.ok(firstBody !== undefined);
  const [documentId, text] = firstBody;
  const target = a.documents.find((d) => d.documentId === documentId);
  assert.ok(target !== undefined);
  const scope = { scopeId: `story:${one.storyId}`, actorId: alice.userId };
  const at = await oneRow<PathRow>(
    `select path from collection_document_version where version_id = $1`,
    [target.versionId],
  );
  const edit = prepareManagedEdition(scope, {
    collectionId: one.collectionId,
    operationId: randomUUID(),
    baseEdition: a.edition,
    changes: [
      {
        kind: 'update',
        documentId,
        expectedVersionId: target.versionId,
        path: at.path,
        body: `${text} Edited.`,
      },
    ],
  });
  assert.ok(edit.kind === 'ok', JSON.stringify(edit));
  const committed = await fx.runtime.transaction((tx) =>
    commitManagedEdition(tx, scope, edit.prepared),
  );
  assert.equal(committed.kind, 'committed');
  assert.equal((await corpus(one.collectionId)).length, mineBefore.length + 1);
  assert.deepEqual(await corpus(two.collectionId), otherBefore);
  assert.deepEqual((await documentsOf(two.storyId)).bodies, b.bodies);
});

test('stale pins publish nothing', async () => {
  const target = await preparedLaunch();
  const gone = await delistedRelease();
  const before = await counts();
  const stale = [
    { pin: { ...pin, digest: 'f'.repeat(64) } },
    { pin: { ...pin, version: 2 } },
    { release: gone },
  ];
  for (const over of stale) {
    await assert.rejects(publish(target, over), refusal('selection-stale'));
  }
  assert.deepEqual(await counts(), before);
});

test('tampered held text publishes nothing', async () => {
  const target = await preparedLaunch();
  const before = await counts();
  for (const [what, alter] of TAMPERED_TEXT) {
    await assert.rejects(
      publish(target, { release: altered(release, pin, alter) }),
      refusal('corrupt'),
      what,
    );
  }
  assert.deepEqual(await counts(), before);
});

test('attempt-bearing, base-nonzero, generated, foreign and unauthorized admissions publish nothing', async () => {
  const busy = await preparedLaunch();
  await insertAttempt(admin, busy.admissionId);

  const generated = await (async () => {
    const a = await seedStory(fx);
    return {
      storyId: a.storyId,
      userId: alice.userId,
      admissionId: a.admissionId,
      collectionId: await collectionOf(a.storyId),
    };
  })();

  // The schema keeps a prepared opening at base 0; a base-1 admission is a continuation.
  const published = await preparedLaunch();
  await publish(published);
  const insert = (purpose: string, id: string) =>
    admin.query(
      `insert into story_play_admission
         (id, story_id, purpose, base_sequence, base_kind, chosen_option_ordinal, member_id, configuration_revision, intent)
       select $1, story_id, $2, 1, 'passage', 1, member_id, configuration_revision, intent
         from story_play_admission where id = $3`,
      [id, purpose, published.admissionId],
    );
  await assert.rejects(
    insert('prepared-opening', randomUUID()),
    (e: { code?: string }) => e.code === '23514',
  );
  const continuation = randomUUID();
  await insert('continuation', continuation);

  const open = await preparedLaunch();
  const before = await counts();
  await assert.rejects(publish(busy), refusal('has-attempt'));
  await assert.rejects(publish(generated), refusal('foreign-admission'));
  await assert.rejects(
    publish({ ...published, admissionId: continuation }),
    refusal('foreign-admission'),
  );
  await assert.rejects(
    publish({ ...open, collectionId: busy.collectionId }),
    refusal('foreign-collection'),
  );
  await assert.rejects(publish({ ...open, userId: bob.userId }), {
    name: 'AuthorityDenied',
  });
  assert.deepEqual(await counts(), before);
});
