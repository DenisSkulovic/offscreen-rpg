// The erasure of whole collections on a real database. Requires DB_TEST_ADMIN_URL.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'vitest';
import { getTableName, sql } from 'drizzle-orm';
import * as declared from '../../src/db/index.js';
import {
  alice,
  change,
  commit,
  create,
  newCollection,
  NOT_AVAILABLE,
  person,
  refOf,
  remove,
  services,
  share,
  textAt,
  useDatabase,
} from '../fixtures/collections.js';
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

test('DC-182 a collection of which somebody holds an adoption is in use and keeps every word', async () => {
  const id = await newCollection(store.db);
  const made = await commit(store.db, id, [create('a.md', 'adopted words')]);
  await adopt(id);

  const result = await erase(id);

  assert.deepEqual(result, IN_USE);
  assert.equal(
    await textAt(store.db, refOf(id, made.edition), made.at('a.md').documentId),
    'adopted words',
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
  await giveBack(second);
  const freed = await erase(id);

  assert.deepEqual(given, [{ more: false }, { more: false }]);
  assert.deepEqual(held, IN_USE);
  assert.deepEqual(freed, ERASED);
  assert.deepEqual(await tablesHolding(id), []);
});

test('DC-186 one call gives back at most its limit, says that more remain, and leaves what another adopter holds', async () => {
  const [mine, other] = [randomUUID(), randomUUID()];
  const id = await newCollection(store.db);
  await adopt(id, other);
  for (let at = 0; at < 101; at += 1) {
    await adopt(await newCollection(store.db), mine);
  }

  const first = await giveBack(mine);
  const second = await giveBack(mine);

  assert.deepEqual([first, second], [{ more: true }, { more: false }]);
  assert.deepEqual(await erase(id), IN_USE);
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

test('DC-148 DC-182 an erasure behind an adoption finds the edition adopted', async () => {
  const id = await newCollection(store.db);
  await commit(store.db, id, [create('a.md', 'raced words')]);

  const [adopted, erased] = await inLineForRoot(
    store.fx,
    id,
    () => adopt(id),
    () => erase(id),
  );

  assert.equal(adopted.kind, 'ok');
  assert.deepEqual(erased, IN_USE);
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

test.each([
  'document_collection',
  'collection_edition',
  'collection_document',
  'collection_document_version',
  'collection_operation',
  'collection_indexed_edition',
])(
  'DC-184 the applications cannot delete from %s while the texts of the collection are not erased',
  async (table) => {
    const id = await newCollection(store.db);
    await commit(store.db, id, [create('a.md', 'kept words')]);
    await adopt(id);

    const deleting = store.db.execute(
      sql`
        DELETE FROM ${sql.identifier(table)}
      `,
    );

    await assert.rejects(deleting, (error) => sqlErrorCode(error) === 'P0001');
  },
);
