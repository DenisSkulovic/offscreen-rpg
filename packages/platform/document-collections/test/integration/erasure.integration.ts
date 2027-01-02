// The erasure of whole collections on a real database. Requires DB_TEST_ADMIN_URL.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'vitest';
import { getTableName, sql } from 'drizzle-orm';
import type { SQL } from 'drizzle-orm';
import * as declared from '../../src/db/index.js';
import type { EditionRef } from '../../src/index.js';
import {
  alice,
  allow,
  change,
  commit,
  create,
  newCollection,
  newManaged,
  NOT_AVAILABLE,
  person,
  refOf,
  remove,
  services,
  share,
  textAt,
  useDatabase,
} from '../fixtures/collections.js';
import { runGrep } from '../fixtures/grep.js';
import { inLineForRoot } from '../fixtures/in-line.js';
import { sqlErrorCode } from '../fixtures/sql-error.js';

const store = useDatabase();

const TABLES = [
  declared.documentCollection,
  declared.collectionEdition,
  declared.collectionDocument,
  declared.collectionDocumentVersion,
  declared.collectionGrant,
  declared.collectionOperation,
  declared.collectionIndexedEdition,
  declared.collectionAdoption,
  declared.collectionSearchText,
  declared.collectionSearchChunk,
].map((table) => getTableName(table));

const ERASED = { kind: 'erased' };

const IN_USE = { kind: 'in_use' };

const GIVEN_BACK = { kind: 'given_back', more: false };

function erase(collectionId: string) {
  return services.erasure.eraseCollection(store.db, collectionId);
}

function adopt(collectionId: string, adopterId: string = randomUUID()) {
  return store.db.transaction((tx) =>
    services.adoption.adoptCurrentEdition(tx, alice, adopterId, collectionId),
  );
}

function giveBack(adopterId: string) {
  return store.db.transaction((tx) =>
    services.adoption.giveBackAdoptions(tx, adopterId),
  );
}

/** The text of one document at an edition, as a consumer that took it in reads it. */
async function keptText(ref: EditionRef, documentId: string) {
  const read = await store.db.transaction((tx) =>
    services.reading.readDocumentAt(tx, {
      ref,
      documentId,
      authorize: allow,
    }),
  );
  assert.ok(read.kind === 'ok', JSON.stringify(read));
  return read.text;
}

/** The tables of the package in which some column of some row holds the word. */
async function tablesHolding(word: string): Promise<string[]> {
  const holding: string[] = [];
  for (const table of TABLES) {
    const found = await store.count(sql`
      ${sql.identifier(table)} AS held
      WHERE
        lower(to_jsonb(held)::text) LIKE ${`%${word}%`}
    `);
    if (found > 0) {
      holding.push(table);
    }
  }
  return holding;
}

/** A collection whose every written thing, and every name, holds the word. */
async function writeAll(word: string): Promise<string> {
  const owner = person(`${word}-owner`);
  const id = await newCollection(store.db, { owner, title: `${word} title` });
  await share(store.db, id, person(`${word}-reader`), 'reader', owner);
  const first = await commit(
    store.db,
    id,
    [
      create(`${word}-kept.md`, `${word} body`, {
        title: `${word} document`,
        labels: [`${word} label`],
      }),
      create(`${word}-gone.md`, `${word} removed body`),
    ],
    { owner },
  );
  await commit(
    store.db,
    id,
    [
      change(first.at(`${word}-kept.md`), { body: `${word} second body` }),
      remove(first.at(`${word}-gone.md`)),
    ],
    { owner },
  );
  return id;
}

test('DC-162 DC-166 an erased collection leaves its words and names in no column, and nothing brings it back', async () => {
  const id = await writeAll('quokka');
  const other = await writeAll('wombat');
  const worded = await tablesHolding('quokka');
  const rowed = await tablesHolding(id);

  const results = [await erase(id), await erase(id)];

  assert.deepEqual(results, [ERASED, ERASED]);
  // Without an adoption, two tables stay out; document rows hold ids alone.
  assert.equal(rowed.length, 8, rowed.join(' '));
  assert.equal(worded.length, 7, worded.join(' '));
  assert.deepEqual(await tablesHolding('quokka'), []);
  assert.deepEqual(await tablesHolding(id), []);
  assert.equal((await tablesHolding('wombat')).length, 7);
  assert.equal(
    await store.count(sql`
      stored_text
      WHERE
        scope_id = ${id}
        AND payload IS NOT NULL
    `),
    0,
  );
  const { members, collections } = services;
  assert.deepEqual(
    await members.readCurrentEdition(store.db, alice, id),
    NOT_AVAILABLE,
  );
  assert.deepEqual(
    await collections.setRole(store.db, alice, {
      collectionId: id,
      operationId: randomUUID(),
      userId: 'late',
      role: 'reader',
    }),
    NOT_AVAILABLE,
  );
  assert.deepEqual(
    await services.writing.applyBatch(store.db, alice, {
      collectionId: id,
      operationId: randomUUID(),
      baseEdition: 2,
      changes: [create('late.md', 'late')],
    }),
    NOT_AVAILABLE,
  );
  assert.ok(other !== id);
});

/** Everything a consumer can ask of one edition, the files of its view included. */
async function readsOf(ref: EditionRef, documentIds: readonly string[]) {
  const listed = await store.db.transaction((tx) =>
    services.reading.listDocumentsAt(tx, { ref, authorize: allow }),
  );
  assert.ok(listed.kind === 'ok');
  const documents = [];
  for (const documentId of documentIds) {
    const history = await services.reading.readDocumentHistory(
      store.db,
      ref,
      documentId,
      { authorize: allow, limit: 20 },
    );
    const text = await store.db.transaction((tx) =>
      services.reading.readDocumentAt(tx, {
        ref,
        documentId,
        authorize: allow,
      }),
    );
    documents.push({ history, text });
  }
  const changes = await store.db.transaction((tx) =>
    services.reading.readEditionChanges(tx, ref, { limit: 100 }),
  );
  const found = await services.search.searchDocuments(store.db, ref, {
    query: 'amber',
    mode: 'content',
    limit: 20,
    authorize: allow,
  });
  const grepped = await runGrep(store.db, ref, { pattern: 'amber' });
  const files = [];
  const view = services.mountEdition(store.db, {
    edition: ref,
    authorize: allow,
  });
  for (const { path } of listed.documents) {
    files.push(await view.readFile(path, { encoding: 'utf8' }));
  }
  return { listed, documents, changes, found, grepped, files };
}

/** The end of a version that the erasure takes away is reported as none. */
function endedUpTo(
  newest: number,
  reads: Awaited<ReturnType<typeof readsOf>>,
): unknown {
  return JSON.parse(
    JSON.stringify(reads, (key, value: unknown) =>
      key === 'toEdition' && typeof value === 'number' && value > newest
        ? null
        : value,
    ),
  );
}

test('DC-181 DC-79 DC-68 every edition up to the newest adopted one reads after the erasure as before it', async () => {
  const id = await newCollection(store.db);
  const one = await commit(store.db, id, [
    create('a.md', 'amber one'),
    create('gone.md', 'amber gone'),
  ]);
  const two = await commit(store.db, id, [
    change(one.at('a.md'), { path: 'b.md', body: 'amber two' }),
  ]);
  await adopt(id);
  await commit(store.db, id, [remove(one.at('gone.md'))]);
  const four = await commit(store.db, id, [create('c.md', 'amber four')]);
  await adopt(id);
  await commit(store.db, id, [
    change(two.at('b.md'), { body: 'amber five' }),
    create('later.md', 'amber later'),
  ]);
  await commit(store.db, id, [remove(four.at('c.md'))]);
  const ids = [one.at('a.md'), one.at('gone.md'), four.at('c.md')].map(
    (made) => made.documentId,
  );
  const read = async () => {
    const all = [];
    for (let edition = 1; edition <= 4; edition += 1) {
      all.push(await readsOf(refOf(id, edition), ids));
    }
    return all;
  };
  const before = await read();

  const result = await erase(id);

  assert.deepEqual(result, ERASED);
  assert.deepEqual(
    JSON.parse(JSON.stringify(await read())),
    before.map((reads) => endedUpTo(4, reads)),
  );
  for (const edition of [5, 6]) {
    assert.deepEqual(
      await store.db.transaction((tx) =>
        services.reading.listDocumentsAt(tx, {
          ref: refOf(id, edition),
          authorize: allow,
        }),
      ),
      NOT_AVAILABLE,
    );
  }
});

test('DC-181 DC-79 a text that a kept edition shares with later versions stays readable', async () => {
  const id = await newCollection(store.db);
  const one = await commit(store.db, id, [
    create('renamed.md', 'amber renamed'),
    create('copied.md', 'amber copied'),
    create('returned.md', 'amber returned'),
  ]);
  await adopt(id);
  // Later versions that hold the same words: a new path, a second document and an old text again.
  const two = await commit(store.db, id, [
    change(one.at('renamed.md'), { path: 'moved.md' }),
    create('second.md', 'amber copied'),
    change(one.at('returned.md'), { body: 'amber other' }),
  ]);
  await commit(store.db, id, [
    change(two.at('returned.md'), { body: 'amber returned' }),
  ]);
  const ids = ['renamed.md', 'copied.md', 'returned.md'].map(
    (path) => one.at(path).documentId,
  );
  const before = await readsOf(refOf(id, 1), ids);

  const result = await erase(id);

  assert.deepEqual(result, ERASED);
  assert.deepEqual(
    JSON.parse(JSON.stringify(await readsOf(refOf(id, 1), ids))),
    endedUpTo(1, before),
  );
});

test('DC-181 DC-52 DC-78 an edition searched on demand that becomes the newest still finds its words', async () => {
  const id = await newCollection(store.db);
  const first = await commit(store.db, id, [create('a.md', 'zebra')]);
  await commit(store.db, id, [change(first.at('a.md'), { body: 'other' })]);
  // As an edition too large to index at its adoption is recorded.
  const pin = { collectionId: id, edition: first.edition };
  await store.db
    .insert(declared.collectionIndexedEdition)
    .values({ ...pin, mode: 'on-demand' });
  await store.db
    .insert(declared.collectionAdoption)
    .values({ ...pin, adopterId: randomUUID() });

  await erase(id);
  const found = await services.search.searchDocuments(
    store.db,
    refOf(id, first.edition),
    { query: 'zebra', mode: 'content', limit: 5, authorize: allow },
  );

  assert.ok(found.kind === 'ok', JSON.stringify(found));
  assert.equal(found.items.length, 1);
});

test('DC-181 DC-187 of what came after the newest adopted edition, and of who made it, nothing is kept', async () => {
  const owner = person('quokka-owner');
  const id = await newCollection(store.db, { owner, title: 'Plain' });
  await share(store.db, id, person('quokka-reader'), 'reader', owner);
  const first = await commit(store.db, id, [create('a.md', 'kept words')], {
    owner,
  });
  await store.db.transaction((tx) =>
    services.adoption.adoptCurrentEdition(tx, owner, randomUUID(), id),
  );
  await commit(
    store.db,
    id,
    [
      change(first.at('a.md'), { body: 'quokka body' }),
      create('quokka.md', 'quokka other', {
        title: 'quokka document',
        labels: ['quokka label'],
      }),
    ],
    { owner, title: 'quokka title' },
  );

  const results = [await erase(id), await erase(id)];

  assert.deepEqual(results, [ERASED, ERASED]);
  assert.deepEqual(await tablesHolding('quokka'), []);
  assert.equal(
    await store.count(sql`
      stored_text
      WHERE
        scope_id = ${id}
        AND payload IS NOT NULL
    `),
    1,
  );
  assert.equal(
    await store.count(sql`
      document_collection
      WHERE
        id = ${id}
        AND mode = 'erased'
    `),
    1,
  );
});

test('DC-166 DC-39 every ordinary operation on a collection erased in part is not available', async () => {
  const id = await newCollection(store.db);
  await commit(store.db, id, [create('a.md', 'kept words')]);
  await adopt(id);
  await erase(id);

  const results = [
    await adopt(id),
    await services.members.readCurrentEdition(store.db, alice, id),
    await services.writing.applyBatch(store.db, alice, {
      collectionId: id,
      operationId: randomUUID(),
      baseEdition: 1,
      changes: [create('late.md', 'late')],
    }),
    await services.collections.setRole(store.db, alice, {
      collectionId: id,
      operationId: randomUUID(),
      userId: 'late',
      role: 'reader',
    }),
  ];

  assert.deepEqual(
    results,
    results.map(() => NOT_AVAILABLE),
  );
});

test.each([
  {
    state: 'retired',
    make: async () => {
      const id = await newCollection(store.db);
      await adopt(id);
      await services.collections.retireCollection(store.db, alice, {
        collectionId: id,
        operationId: randomUUID(),
      });
      return id;
    },
  },
  {
    state: 'public',
    make: async () => {
      const id = await newCollection(store.db);
      await adopt(id);
      await store.db.execute(sql`
        UPDATE document_collection
        SET
          is_public = TRUE
        WHERE
          id = ${id}
      `);
      return id;
    },
  },
  {
    state: 'managed',
    make: async () => {
      const id = await newManaged(store.db, {
        scopeId: randomUUID(),
        actorId: alice.userId,
      });
      await store.db
        .insert(declared.collectionAdoption)
        .values({ collectionId: id, edition: 0, adopterId: randomUUID() });
      return id;
    },
  },
])(
  'DC-181 DC-187 a $state collection is erased, and its kept root says neither that nor whose it was',
  async ({ make }) => {
    const id = await make();

    const result = await erase(id);

    assert.deepEqual(result, ERASED);
    assert.equal(
      await store.count(sql`
        document_collection
        WHERE
          id = ${id}
          AND mode = 'erased'
          AND retired_at IS NULL
          AND NOT is_public
          AND manager_scope_id IS NULL
      `),
      1,
    );
  },
);

test('DC-182 while another package refers to a document that would go, nothing of an adopted collection is erased', async () => {
  const id = await newCollection(store.db);
  await commit(store.db, id, [create('a.md', 'kept words')]);
  await adopt(id);
  const later = await commit(store.db, id, [create('b.md', 'later words')]);
  const { documentId } = later.at('b.md');
  const owner = await store.fx.openClient('owner');
  await owner.query(
    `
      CREATE TABLE consumer_of_later (
        document_id uuid REFERENCES collection_document (id)
      )
    `,
  );
  await owner.query(
    `
      INSERT INTO
        consumer_of_later
      VALUES
        ($1)
    `,
    [documentId],
  );
  await owner.end();

  const result = await erase(id);

  assert.deepEqual(result, IN_USE);
  assert.equal(
    await textAt(store.db, refOf(id, later.edition), documentId),
    'later words',
  );
});

test('DC-185 DC-186 an edition is held until each of its adopters has given it back, and then its collection is erased', async () => {
  const id = await newCollection(store.db);
  await commit(store.db, id, [create('a.md', 'shared words')]);
  const [first, second] = [randomUUID(), randomUUID()];
  await adopt(id, first);
  await adopt(id, first);
  await adopt(id, second);

  const given = [await giveBack(first), await giveBack(first)];
  const held = await erase(id);
  const kept = await tablesHolding(id);
  await giveBack(second);
  const freed = await erase(id);

  assert.deepEqual(given, [GIVEN_BACK, GIVEN_BACK]);
  assert.deepEqual(held, ERASED);
  assert.ok(kept.includes('collection_edition'), kept.join(' '));
  assert.deepEqual(freed, ERASED);
  assert.deepEqual(await tablesHolding(id), []);
});

test('DC-186 one call gives back at most its limit, says that more remain, and leaves what another adopter holds', async () => {
  const [mine, other] = [randomUUID(), randomUUID()];
  const id = await newCollection(store.db);
  await adopt(id, other);
  for (let at = 0; at < 11; at += 1) {
    await adopt(await newCollection(store.db), mine);
  }

  const first = await giveBack(mine);
  const second = await giveBack(mine);

  assert.deepEqual(
    [first, second],
    [{ kind: 'given_back', more: true }, GIVEN_BACK],
  );
  await erase(id);
  assert.equal(
    await store.count(sql`
      collection_edition
      WHERE
        collection_id = ${id}
    `),
    1,
  );
});

test.each([
  {
    held: 'collection',
    columns: 'collection_id',
    target: 'document_collection (id)',
  },
  {
    held: 'edition',
    columns: 'collection_id, edition',
    target: 'collection_edition (collection_id, edition)',
  },
  {
    held: 'document',
    columns: 'document_id',
    target: 'collection_document (id)',
  },
])(
  'DC-182 a collection whose $held another package refers to is in use, and nothing of it is erased',
  async ({ held, columns, target }) => {
    const id = await newCollection(store.db);
    const made = await commit(store.db, id, [create('a.md', 'held words')]);
    const { documentId } = made.at('a.md');
    const owner = await store.fx.openClient('owner');
    const reference = `consumer_of_${held}`;
    await owner.query(
      `
        CREATE TABLE ${reference} (
          collection_id uuid,
          edition int,
          document_id uuid,
          FOREIGN KEY (${columns}) REFERENCES ${target} ON DELETE RESTRICT
        )
      `,
    );
    await owner.query(
      `
        INSERT INTO
          ${reference}
        VALUES
          ($1, $2, $3)
      `,
      [id, made.edition, documentId],
    );
    await owner.end();

    const result = await erase(id);

    assert.deepEqual(result, IN_USE);
    assert.equal(
      await textAt(store.db, refOf(id, made.edition), documentId),
      'held words',
    );
  },
);

test('DC-148 DC-182 an erasure behind an adoption keeps the adopted edition', async () => {
  const id = await newCollection(store.db);
  const made = await commit(store.db, id, [create('a.md', 'raced words')]);

  const [adopted, erased] = await inLineForRoot(
    store.fx,
    id,
    () => adopt(id),
    () => erase(id),
  );

  assert.equal(adopted.kind, 'ok');
  assert.deepEqual(erased, ERASED);
  assert.equal(
    await keptText(refOf(id, made.edition), made.at('a.md').documentId),
    'raced words',
  );
});

test('DC-182 an adoption behind an erasure finds nothing', async () => {
  const id = await newCollection(store.db);
  await commit(store.db, id, [create('a.md', 'raced words')]);

  const [erased, adopted] = await inLineForRoot(
    store.fx,
    id,
    () => erase(id),
    () => adopt(id),
  );

  assert.deepEqual(erased, ERASED);
  assert.deepEqual(adopted, NOT_AVAILABLE);
});

const GUARDED = [
  'document_collection',
  'collection_edition',
  'collection_document',
  'collection_document_version',
  'collection_operation',
  'collection_indexed_edition',
];

/** The guard refuses with a raised error, whatever keys would say afterwards. */
async function refused(statement: SQL): Promise<void> {
  await assert.rejects(
    store.db.execute(statement),
    (error) => sqlErrorCode(error) === 'P0001',
  );
}

function mark(collectionId: string) {
  return store.db.execute(sql`
    UPDATE document_collection
    SET
      mode = 'erased',
      creator_user_id = NULL,
      creation_operation_id = NULL,
      creation_digest = NULL
    WHERE
      id = ${collectionId}
  `);
}

/** Adopted at edition 1, the newest adopted one; edition 2 and its pin are later. */
async function adoptedBeforeItsNewestEdition(): Promise<string> {
  const id = await newCollection(store.db);
  const first = await commit(store.db, id, [create('a.md', 'kept words')]);
  await adopt(id);
  await commit(store.db, id, [
    change(first.at('a.md'), { body: 'later words' }),
    create('b.md', 'later document'),
  ]);
  const leaving = randomUUID();
  await adopt(id, leaving);
  await giveBack(leaving);
  return id;
}

test.each(GUARDED)(
  'DC-184 the applications cannot delete from %s while the collection is not marked as erased',
  async (table) => {
    const id = await adoptedBeforeItsNewestEdition();
    const column = sql.identifier(
      table === 'document_collection' ? 'id' : 'collection_id',
    );

    await refused(sql`
      DELETE FROM ${sql.identifier(table)}
      WHERE
        ${column} = ${id}
    `);
  },
);

test('DC-184 the link of an edition to its operation cannot be taken away without the mark', async () => {
  const id = await adoptedBeforeItsNewestEdition();

  await refused(sql`
    UPDATE collection_edition
    SET
      operation_id = NULL
    WHERE
      collection_id = ${id}
  `);
});

test.each([
  { table: 'collection_edition', begins: 'edition' },
  { table: 'collection_indexed_edition', begins: 'edition' },
  { table: 'collection_document_version', begins: 'from_edition' },
])(
  'DC-184 a marked collection keeps what %s holds up to the newest adopted edition',
  async ({ table, begins }) => {
    const id = await adoptedBeforeItsNewestEdition();
    await mark(id);

    await refused(sql`
      DELETE FROM ${sql.identifier(table)}
      WHERE
        collection_id = ${id}
        AND ${sql.identifier(begins)} = 1
    `);
  },
);

test('DC-184 a marked collection lets go of what began after the newest adopted edition', async () => {
  const id = await adoptedBeforeItsNewestEdition();
  await mark(id);
  const after = [
    sql`
      DELETE FROM collection_indexed_edition
      WHERE
        collection_id = ${id}
        AND edition > 1
    `,
    sql`
      DELETE FROM collection_document_version
      WHERE
        collection_id = ${id}
        AND from_edition > 1
    `,
    sql`
      UPDATE collection_document_version
      SET
        to_edition = NULL
      WHERE
        collection_id = ${id}
        AND to_edition > 1
    `,
    sql`
      UPDATE collection_edition
      SET
        operation_id = NULL
      WHERE
        collection_id = ${id}
    `,
    sql`
      DELETE FROM collection_edition
      WHERE
        collection_id = ${id}
        AND edition > 1
    `,
    sql`
      DELETE FROM collection_operation
      WHERE
        collection_id = ${id}
    `,
    sql`
      DELETE FROM collection_document AS made
      WHERE
        collection_id = ${id}
        AND NOT EXISTS (
          SELECT
            1
          FROM
            collection_document_version
          WHERE
            document_id = made.id
        )
    `,
  ];

  const deleted: (number | null)[] = [];
  for (const statement of after) {
    deleted.push((await store.db.execute(statement)).rowCount);
  }

  assert.ok(
    deleted.every((rows) => rows !== null && rows > 0),
    deleted.join(' '),
  );
});

test.each([
  {
    change: 'taken back',
    set: sql`
      mode = 'ordinary',
      creator_user_id = 'back',
      creation_operation_id = gen_random_uuid(),
      creation_digest = repeat('0', 64)
    `,
  },
  { change: 'written over', set: sql`is_public = false` },
])('DC-184 the mark of an erased collection cannot be $change', async (row) => {
  const id = await newCollection(store.db);
  await mark(id);

  await refused(sql`
    UPDATE document_collection
    SET
      ${row.set}
    WHERE
      id = ${id}
  `);
});

/**
 * Adopted at edition 2 by `early` and at edition 4 by `late`, with a fifth edition after both.
 * Every word up to edition 2 is amber, those up to 4 numbat and the rest okapi.
 */
async function adoptedAtTwoAndFour() {
  const id = await newCollection(store.db);
  const [early, late] = [randomUUID(), randomUUID()];
  const one = await commit(store.db, id, [create('a.md', 'amber one')]);
  const two = await commit(store.db, id, [
    change(one.at('a.md'), { body: 'amber two' }),
  ]);
  await adopt(id, early);
  const three = await commit(store.db, id, [
    create('numbat.md', 'amber numbat'),
  ]);
  await commit(store.db, id, [
    change(two.at('a.md'), { body: 'amber numbat four' }),
  ]);
  await adopt(id, late);
  await commit(store.db, id, [create('okapi.md', 'amber okapi')]);
  return {
    id,
    early,
    late,
    documentIds: [one.at('a.md').documentId, three.at('numbat.md').documentId],
  };
}

function newestEdition(collectionId: string) {
  return store.rows<{ newest: number }>(sql`
    SELECT
      max(edition) AS newest
    FROM
      collection_edition
    WHERE
      collection_id = ${collectionId}
  `);
}

test('DC-188 what was kept for one adopter goes when they give it back, and nobody else loses anything', async () => {
  const { id, early, late, documentIds } = await adoptedAtTwoAndFour();
  await erase(id);
  const read = async () => [
    await readsOf(refOf(id, 1), documentIds.slice(0, 1)),
    await readsOf(refOf(id, 2), documentIds.slice(0, 1)),
  ];
  const before = await read();

  const first = await giveBack(late);

  assert.deepEqual(first, GIVEN_BACK);
  assert.deepEqual(await tablesHolding('numbat'), []);
  assert.deepEqual(await newestEdition(id), [{ newest: 2 }]);
  assert.deepEqual(
    JSON.parse(JSON.stringify(await read())),
    before.map((reads) => endedUpTo(2, reads)),
  );

  const last = await giveBack(early);

  assert.deepEqual(last, GIVEN_BACK);
  assert.deepEqual(await tablesHolding(id), []);
});

test('DC-188 two last adopters who give back at once leave nothing', async () => {
  const { id, early, late } = await adoptedAtTwoAndFour();
  await erase(id);

  const given = await inLineForRoot(
    store.fx,
    id,
    () => giveBack(early),
    () => giveBack(late),
  );

  assert.deepEqual(given, [GIVEN_BACK, GIVEN_BACK]);
  assert.deepEqual(await tablesHolding(id), []);
});

test.each(['before', 'behind'])(
  'DC-182 DC-188 a giving back %s an erasure keeps only what the adopter who stays reads',
  async (order) => {
    const { id, late } = await adoptedAtTwoAndFour();
    const giving = () => giveBack(late);
    const erasing = () => erase(id);

    const results =
      order === 'before'
        ? await inLineForRoot(store.fx, id, giving, erasing)
        : (await inLineForRoot(store.fx, id, erasing, giving)).reverse();

    assert.deepEqual(results, [GIVEN_BACK, ERASED]);
    assert.deepEqual(await tablesHolding('numbat'), []);
    assert.deepEqual(await tablesHolding('okapi'), []);
    assert.deepEqual(await newestEdition(id), [{ newest: 2 }]);
  },
);

test('DC-189 while a reference is still there, giving back gives nothing back, and the transaction goes on', async () => {
  // The refusal comes at the second one, when the first is already erased further.
  const [one, two] = [await adoptedAtTwoAndFour(), await adoptedAtTwoAndFour()];
  const [first, { id, late, documentIds }] =
    one.id < two.id ? [one, two] : [two, one];
  await adopt(first.id, late);
  await erase(id);
  await erase(first.id);
  const owner = await store.fx.openClient('owner');
  await owner.query(
    `
      CREATE TABLE consumer_of_kept (
        document_id uuid REFERENCES collection_document (id)
      )
    `,
  );
  await owner.query(
    `
      INSERT INTO
        consumer_of_kept
      VALUES
        ($1)
    `,
    [documentIds[1]],
  );
  await owner.end();
  const held = await tablesHolding('numbat');

  const [given, adoptions] = await store.db.transaction(async (tx) => [
    await services.adoption.giveBackAdoptions(tx, late),
    await tx.execute(sql`
      SELECT
        1
      FROM
        collection_adoption
      WHERE
        adopter_id = ${late}
    `),
  ]);

  assert.deepEqual(given, IN_USE);
  assert.equal(adoptions.rowCount, 2);
  assert.deepEqual(await tablesHolding('numbat'), held);
  assert.deepEqual(await newestEdition(first.id), [{ newest: 5 }]);
});

test('DC-190 giving back in a repeatable read transaction is refused, and the record stays', async () => {
  const id = await newCollection(store.db);
  const adopter = randomUUID();
  await adopt(id, adopter);

  const giving = store.db.transaction(
    (tx) => services.adoption.giveBackAdoptions(tx, adopter),
    { isolationLevel: 'repeatable read' },
  );

  await assert.rejects(giving, /READ COMMITTED/);
  assert.equal(
    await store.count(sql`
      collection_adoption
      WHERE
        adopter_id = ${adopter}
    `),
    1,
  );
});

function eraseContent(collectionId: string) {
  return store.db.transaction((tx) =>
    services.erasure.eraseContent(tx, collectionId),
  );
}

/** A table of another package that refers to a consumer's kind of collection by its id alone. */
async function referTo(table: string, collectionId: string): Promise<void> {
  const owner = await store.fx.openClient('owner');
  await owner.query(
    `
      CREATE TABLE ${table} (
        collection_id uuid REFERENCES document_collection (id)
      )
    `,
  );
  await owner.query(
    `
      INSERT INTO
        ${table}
      VALUES
        ($1)
    `,
    [collectionId],
  );
  await owner.end();
}

test('DC-191 the content of a collection that another package refers to goes, its bare identity stays, and a repeat succeeds', async () => {
  const id = await newCollection(store.db);
  await commit(store.db, id, [create('a.md', 'walrus words')]);
  await referTo('consumer_of_content', id);
  assert.notDeepEqual(await tablesHolding('walrus'), []);

  const first = await eraseContent(id);
  const second = await eraseContent(id);

  assert.deepEqual([first, second], [ERASED, ERASED]);
  assert.deepEqual(await tablesHolding('walrus'), []);
  assert.equal(
    await store.count(sql`
      document_collection
      WHERE
        id = ${id}
        AND mode = 'erased'
    `),
    1,
  );
  assert.equal(
    await store.count(sql`
      collection_edition
      WHERE
        collection_id = ${id}
    `),
    0,
  );
});

test('DC-182 DC-191 content that another package refers to is in use, and the transaction of the consumer goes on', async () => {
  const id = await newCollection(store.db);
  const made = await commit(store.db, id, [create('a.md', 'narwhal words')]);
  const owner = await store.fx.openClient('owner');
  await owner.query(
    `
      CREATE TABLE consumer_of_kept_content (
        document_id uuid REFERENCES collection_document (id)
      )
    `,
  );
  await owner.query(
    `
      INSERT INTO
        consumer_of_kept_content
      VALUES
        ($1)
    `,
    [made.at('a.md').documentId],
  );
  await owner.end();

  const answers = await store.db.transaction(async (tx) => [
    await services.erasure.eraseContent(tx, id),
    await tx
      .execute(
        sql`
          SELECT
            1
        `,
      )
      .then(() => 'goes on'),
  ]);

  assert.deepEqual(answers, [IN_USE, 'goes on']);
  assert.equal(
    await textAt(store.db, refOf(id, made.edition), made.at('a.md').documentId),
    'narwhal words',
  );
});

test('DC-191 an erasure of content that the consumer takes back erases nothing', async () => {
  const id = await newCollection(store.db);
  await commit(store.db, id, [create('a.md', 'dugong words')]);
  const held = await tablesHolding('dugong');

  await assert.rejects(
    store.db.transaction(async (tx) => {
      await services.erasure.eraseContent(tx, id);
      throw new Error('taken back');
    }),
    /taken back/,
  );

  assert.deepEqual(await tablesHolding('dugong'), held);
});
