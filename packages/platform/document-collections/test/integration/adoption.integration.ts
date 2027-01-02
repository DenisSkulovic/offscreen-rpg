// Adoption of a collection's edition by a consumer: races with its source, and the search text an
// adopted edition keeps. Requires DB_TEST_ADMIN_URL.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'vitest';
import { sql } from 'drizzle-orm';
import { CodecBusyError } from '@offscreen/text-versioning';
import { createTextStore } from '@offscreen/text-versioning/store';
import { MAX_STORED_BODY_BYTES } from '../../src/db/search.table.js';
import { DOCUMENT_LIMITS } from '../../src/schemas/limits.types.js';
import type { Adopted } from '../../src/collections/adoption/adoption.types.js';
import type { NotAvailable } from '../../src/operations/operation.types.js';
import type { GrantResult } from '../../src/collections/collection.types.js';
import { AdoptionRepository } from '../../src/collections/adoption/adoption.repository.js';
import { AdoptionService } from '../../src/collections/adoption/adoption.service.js';
import { CollectionLockRepository } from '../../src/operations/collection-lock.repository.js';
import { DocumentTextService } from '../../src/texts/document-text.service.js';
import { SearchTextRepository } from '../../src/texts/search-text.repository.js';
import { DocumentVersionRepository } from '../../src/versions/document-version.repository.js';
import { EditionRepository } from '../../src/versions/edition.repository.js';
import {
  alice,
  allow,
  change,
  commit,
  committed,
  create,
  newCollection,
  person,
  refOf,
  revoke,
  services,
  share,
  textAt,
  useDatabase,
} from '../fixtures/collections.js';
import { inLineForRoot } from '../fixtures/in-line.js';
import { must } from '../fixtures/must.js';

const store = useDatabase();

const { adoption } = services;

const ADOPTER = randomUUID();

async function indexedTexts(collectionId: string): Promise<string[]> {
  return (
    await store.rows<{ text: string }>(
      sql`
SELECT
  text
FROM
  collection_search_text
WHERE
  collection_id = ${collectionId}
ORDER BY
  text
`,
    )
  ).map((row) => row.text);
}

function adopt(
  collectionId: string,
  edition: number,
  by = adoption,
): Promise<Adopted | NotAvailable> {
  return store.db.transaction((tx) =>
    by.requireAdoptableEdition(
      tx,
      alice,
      ADOPTER,
      refOf(collectionId, edition),
    ),
  );
}

/** An adoption whose text store has no decoding capacity left. */
function busyAdoption() {
  const versions = new DocumentVersionRepository();
  const texts = createTextStore();
  return new AdoptionService(
    new CollectionLockRepository(),
    new EditionRepository(),
    new AdoptionRepository(),
    new DocumentTextService(new SearchTextRepository(), versions, {
      findLiveTextsByDigest: texts.findLiveTextsByDigest.bind(texts),
      prepareText: texts.prepareText.bind(texts),
      putTexts: texts.putTexts.bind(texts),
      readTexts: () => Promise.reject(new CodecBusyError()),
    }),
    services.erasure,
  );
}

test('DC-101 a publication racing the adoption is the edition adopted, or follows the commit of the adoption', async () => {
  const id = await newCollection(store.db);
  const publish = (path: string, baseEdition: number) => () =>
    services.writing.applyBatch(store.db, alice, {
      collectionId: id,
      operationId: randomUUID(),
      baseEdition,
      changes: [create(path, path)],
    });
  const adopt = () =>
    store.db.transaction((tx) =>
      adoption.adoptCurrentEdition(tx, alice, ADOPTER, id),
    );
  const adopted = (edition: number) => ({
    kind: 'ok',
    pin: refOf(id, edition),
    title: 'Notes',
  });

  const [ahead, after] = await inLineForRoot(
    store.fx,
    id,
    publish('a.md', 0),
    adopt,
  );
  assert.equal(committed(ahead).edition, 1);
  assert.deepEqual(after, adopted(1));

  const [before, behind] = await inLineForRoot(
    store.fx,
    id,
    adopt,
    publish('b.md', 1),
  );
  assert.deepEqual(before, adopted(1));
  assert.equal(committed(behind).edition, 2);
});

test('DC-79 a revocation waits for the adoption to commit, and the adopted edition stays readable after it and a later edit', async () => {
  const reader = person('reader');
  const id = await newCollection(store.db);
  await share(store.db, id, reader, 'reader');
  const doc = (await commit(store.db, id, [create('a.md', 'v1')])).at('a.md');
  const pin = refOf(id, 1);

  let revocation: Promise<GrantResult> | undefined;
  let revoked = false;
  const admitted = await store.db.transaction(async (tx) => {
    const result = await adoption.requireAdoptableEdition(
      tx,
      reader,
      ADOPTER,
      pin,
    );
    revocation = revoke(store.db, id, reader).finally(() => {
      revoked = true;
    });
    await store.fx.waitUntilBlocked();
    assert.equal(revoked, false);
    return result;
  });
  assert.ok(admitted.kind === 'ok');
  assert.deepEqual(admitted.pin, pin);
  assert.equal((await must(revocation)).kind, 'grant-revoked');
  await commit(store.db, id, [change(doc, { body: 'v2' })]);

  const read = await store.db.transaction((tx) =>
    services.reading.readDocumentAt(tx, {
      ref: admitted.pin,
      documentId: doc.documentId,
      authorize: allow,
    }),
  );
  assert.ok(read.kind === 'ok' && read.text === 'v1');
});

test('DC-52 an edit drops the search text it replaces, unless an adopted edition holds it', async () => {
  const id = await newCollection(store.db);
  let doc = (await commit(store.db, id, [create('a.md', 'text 1')])).at('a.md');
  const edit = async (body: string) => {
    doc = (await commit(store.db, id, [change(doc, { body })])).at('a.md');
  };
  assert.equal((await adopt(id, 1)).kind, 'ok');
  await edit('text 2');
  assert.deepEqual(await indexedTexts(id), ['text 1', 'text 2']);
  await edit('text 3');
  assert.deepEqual(await indexedTexts(id), ['text 1', 'text 3']);
});

test('DC-81 an adoption that finds no decoding capacity fails as busy and leaves no pin, so a later one still indexes the edition', async () => {
  const id = await newCollection(store.db);
  const first = await commit(store.db, id, [create('a.md', 'text 1')]);
  await commit(store.db, id, [change(first.at('a.md'), { body: 'text 2' })]);

  await assert.rejects(adopt(id, 1, busyAdoption()), CodecBusyError);
  assert.equal(
    await store.count(
      sql`collection_indexed_edition WHERE collection_id = ${id}`,
    ),
    0,
  );

  assert.equal((await adopt(id, 1)).kind, 'ok');
  assert.deepEqual(await indexedTexts(id), ['text 1', 'text 2']);
});

/** Stores as a release did that admitted more: the only way left to make such a body. */
async function whenMoreWasAdmitted<T>(write: () => Promise<T>): Promise<T> {
  const { bodyBytes } = DOCUMENT_LIMITS;
  Object.assign(DOCUMENT_LIMITS, { bodyBytes: MAX_STORED_BODY_BYTES });
  try {
    return await write();
  } finally {
    Object.assign(DOCUMENT_LIMITS, { bodyBytes });
  }
}

test('DC-170 a body stored when more was admitted is read, renamed, adopted and searched as any other', async () => {
  const body = 'old lantern '.repeat(50_000);
  const id = await newCollection(store.db);
  const made = await whenMoreWasAdmitted(() =>
    commit(store.db, id, [create('a.md', body)]),
  );
  const { documentId } = made.at('a.md');
  assert.equal(await textAt(store.db, refOf(id, 1), documentId), body);

  const renamed = await commit(store.db, id, [
    change(made.at('a.md'), { path: 'b.md' }),
  ]);
  const ref = refOf(id, renamed.edition);
  assert.equal(await textAt(store.db, ref, documentId), body);

  assert.equal((await adopt(id, renamed.edition)).kind, 'ok');
  await commit(store.db, id, [
    change(renamed.at('b.md'), { body: 'a short one' }),
  ]);
  assert.equal(await textAt(store.db, ref, documentId), body);
  const hits = await services.search.searchDocuments(store.db, ref, {
    query: 'lantern',
    mode: 'content',
    limit: 10,
    authorize: allow,
  });
  assert.ok(hits.kind === 'ok');
  assert.deepEqual(
    hits.items.map((i) => i.path),
    ['b.md'],
  );
});
