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
import { admitInTransaction } from '../../src/admission/admit.js';
import {
  publishPreparedOpening,
  readArchiveDocument,
  readArchiveEntry,
} from '../../src/index.js';
import { PublicationRefusal } from '../../src/publication/prepare.js';
import { provision, type StoryPlayFixture } from '../fixtures/postgres.js';
import { insertAttempt } from '../fixtures/publication.js';
import {
  admitted,
  alice,
  bob,
  launchCommand,
  newProfile,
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
  await admin?.end().catch(() => undefined);
  await fx?.cleanup();
});

const rows = async (text: string, params: unknown[] = []) =>
  (await admin.query(text, params)).rows;

async function collectionOf(storyId: string): Promise<string> {
  const [row] = await rows(
    'select managed_collection_id as id from story where id = $1',
    [storyId],
  );
  return row.id as string;
}

interface Target {
  storyId: string;
  userId: string;
  admissionId: string;
  collectionId: string;
}

/** A base-0 prepared-opening admission written by the admission body. */
async function preparedLaunch(): Promise<Target> {
  const profile = await newProfile(fx.runtime, alice.userId);
  const a = await admitted(
    fx.runtime,
    launchCommand(alice, profile, {
      purpose: 'prepared-opening',
      openingPolicy: undefined,
    }),
  );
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

async function counts() {
  const [row] = await rows(
    `select (select count(*)::int from story) as stories,
            (select count(*)::int from story_play_admission) as admissions,
            (select count(*)::int from story_publication) as publications,
            (select count(*)::int from collection_document_version) as versions,
            (select count(*)::int from story_play_attempt) as attempts`,
  );
  return row as Record<string, number>;
}

const refusal = (code: string) => (error: unknown) =>
  error instanceof PublicationRefusal && error.code === code;

async function documentsOf(storyId: string) {
  const entry = await readArchiveEntry(fx.runtime, alice, {
    storyId,
    sequence: 1,
  });
  assert.ok(entry.kind === 'ok');
  const bodies = new Map<string, string>();
  for (const d of entry.documents) {
    const read = await readArchiveDocument(fx.runtime, alice, {
      storyId,
      publicationId: entry.publication.publicationId,
      documentId: d.documentId,
      versionId: d.versionId,
    });
    const found = read as unknown as { kind: string; text: string };
    assert.equal(found.kind, 'ok');
    bodies.set(d.documentId, found.text);
  }
  return { entry, bodies };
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
        profilePin: await newProfile(fx.runtime, alice.userId),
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
        locks: held.locks,
      },
    ),
  );
  assert.ok(created.kind === 'created', JSON.stringify(created));
  const admissionId = randomUUID();
  await admin.query(
    `insert into story_play_admission
       (id, story_id, purpose, base_sequence, base_kind, chosen_option_ordinal, member_id, configuration_revision, intent)
     select $1, $2, 'prepared-opening', 0, null, null,
            (select id from story_member where story_id = $2), 1, intent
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
  const [row] = await rows(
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
  const { entry, bodies } = await documentsOf(target.storyId);
  assert.equal(entry.publication.passage?.text, bellText('opening.md'));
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
  const [none] = await rows(
    `select (select count(*)::int from story_play_attempt where admission_id = $1) as attempts,
            (select count(*)::int from usage_operation) as operations,
            (select count(*)::int from usage_attempt) as dispatches,
            (select count(*)::int from usage_observation) as observations,
            (select count(*)::int from usage_account) as accounts`,
    [admissionId],
  );
  // Usage holds reservations on operations and attempts: none of either exists.
  assert.deepEqual(none, {
    attempts: 0,
    operations: 0,
    dispatches: 0,
    observations: 0,
    accounts: 0,
  });
});

test('replay and two concurrent calls give one publication', async () => {
  const target = await preparedLaunch();
  const [a, b] = await Promise.all([publish(target), publish(target)]);
  assert.equal(a.publicationId, b.publicationId);
  assert.deepEqual([a.replayed, b.replayed].sort(), [false, true]);
  assert.deepEqual(await publish(target), { ...a, replayed: true });
  const [n] = await rows(
    'select count(*)::int as n from story_publication where story_id = $1',
    [target.storyId],
  );
  assert.equal(n.n, 1);
});

test('two launches have independent publications, editions and documents', async () => {
  const one = await preparedLaunch();
  const two = await preparedLaunch();
  await publish(one);
  await publish(two);
  assert.notEqual(one.collectionId, two.collectionId);
  const a = await documentsOf(one.storyId);
  const b = await documentsOf(two.storyId);
  assert.notEqual(
    a.entry.publication.publicationId,
    b.entry.publication.publicationId,
  );
  assert.equal(a.bodies.size, 4);
  for (const id of a.bodies.keys()) assert.equal(b.bodies.has(id), false);

  // An edit in one story's corpus changes nothing in the other.
  const corpus = (collectionId: string) =>
    rows(
      `select document_id, version_id, from_edition, to_edition, path
       from collection_document_version
       where collection_id = $1 order by document_id, from_edition`,
      [collectionId],
    );
  const [mineBefore, otherBefore] = [
    await corpus(one.collectionId),
    await corpus(two.collectionId),
  ];
  const [documentId, text] = [...a.bodies][0]!;
  const target = a.entry.documents.find((d) => d.documentId === documentId)!;
  const scope = { scopeId: `story:${one.storyId}`, actorId: alice.userId };
  const [at] = await rows(
    `select path from collection_document_version where version_id = $1`,
    [target.versionId],
  );
  const edit = prepareManagedEdition(scope, {
    collectionId: one.collectionId,
    operationId: randomUUID(),
    baseEdition: a.entry.publication.collectionEdition,
    changes: [
      {
        kind: 'update',
        documentId,
        expectedVersionId: target.versionId,
        path: at.path as string,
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

test('stale pins publish nothing, and a launch transaction commits none of its rows', async () => {
  const target = await preparedLaunch();
  const gone = await delistedRelease();
  const before = await counts();
  const stale = [
    { pin: { ...pin, digest: 'f'.repeat(64) } },
    { pin: { ...pin, version: 2 } },
    { release: gone },
  ];
  for (const over of stale)
    await assert.rejects(publish(target, over), refusal('selection-stale'));
  assert.deepEqual(await counts(), before);

  const profile = await newProfile(fx.runtime, alice.userId);
  await assert.rejects(
    fx.runtime.transaction(async (tx) => {
      const a = await admitInTransaction(
        tx,
        launchCommand(alice, profile, {
          purpose: 'prepared-opening',
          openingPolicy: undefined,
        }),
      );
      assert.ok(a.kind === 'admitted', JSON.stringify(a));
      const { rows: story } = await tx.execute<{ id: string }>(
        `select managed_collection_id as id from story where id = '${a.storyId}'`,
      );
      await publishPreparedOpening(tx, {
        storyId: a.storyId,
        userId: alice.userId,
        admissionId: a.admissionId,
        collectionId: story[0]!.id,
        pin,
        release: gone,
      });
    }),
    refusal('selection-stale'),
  );
  assert.deepEqual(await counts(), before);
});

test('tampered held text publishes nothing', async () => {
  const target = await preparedLaunch();
  const before = await counts();
  for (const [what, alter] of TAMPERED_TEXT)
    await assert.rejects(
      publish(target, { release: altered(release, pin, alter) }),
      refusal('corrupt'),
      what,
    );
  assert.deepEqual(await counts(), before);
});

test('attempt-bearing, base-nonzero, generated, foreign and unauthorized admissions publish nothing', async () => {
  const busy = await preparedLaunch();
  await insertAttempt(admin, busy.admissionId);

  const generated = await (async () => {
    const profile = await newProfile(fx.runtime, alice.userId);
    const a = await admitted(fx.runtime, launchCommand(alice, profile));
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
