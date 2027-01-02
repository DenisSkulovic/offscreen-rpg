// The erasure of the collections that only one account is in, on a real database, with its races
// on separate connections. Requires DB_TEST_ADMIN_URL.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'vitest';
import { sql } from 'drizzle-orm';
import {
  commit,
  create,
  newCollection,
  person,
  refOf,
  services,
  share,
  useDatabase,
} from '../fixtures/collections.js';
import { inLineForRoot } from '../fixtures/in-line.js';

type Account = ReturnType<typeof person>;

const store = useDatabase();

function eraseOwn(account: Account) {
  return services.ownCollections.eraseOwnCollections(store.db, account);
}

function erased(count: number, more = false) {
  return { kind: 'erased', erased: count, more };
}

function owned(account: Account) {
  return newCollection(store.db, { owner: account });
}

async function exists(id: string): Promise<boolean> {
  return (await store.count(sql`document_collection WHERE id = ${id}`)) === 1;
}

async function existing(ids: readonly string[]): Promise<boolean[]> {
  return await Promise.all(ids.map(exists));
}

async function members(id: string): Promise<string[]> {
  const rows = await store.rows<{ user_id: string }>(
    sql`
      SELECT
        user_id
      FROM
        collection_grant
      WHERE
        collection_id = ${id}
    `,
  );
  return rows.map((row) => row.user_id).sort();
}

function publish(id: string) {
  return store.rows(
    sql`
      UPDATE document_collection
      SET
        is_public = TRUE
      WHERE
        id = ${id}
    `,
  );
}

/** Another package's reference, which the database enforces. */
async function referTo(...ids: string[]): Promise<void> {
  const owner = await store.fx.openClient('owner');
  await owner.query(`
    CREATE TABLE IF NOT EXISTS consumer_reference (
      collection_id uuid REFERENCES document_collection (id) ON DELETE RESTRICT
    )
  `);
  for (const id of ids) {
    await owner.query(
      `
        INSERT INTO
          consumer_reference
        VALUES
          ($1)
      `,
      [id],
    );
  }
  await owner.end();
}

test('DC-192 the private collections of one account go, also a retired one, and shared, public and foreign ones stay', async () => {
  const [gone, other] = [person('gone'), person('other')];
  const own = await owned(gone);
  await commit(store.db, own, [create('a.md', 'private words')], {
    owner: gone,
  });
  const retired = await owned(gone);
  await services.collections.retireCollection(store.db, gone, {
    collectionId: retired,
    operationId: randomUUID(),
  });
  const shared = await owned(gone);
  await share(store.db, shared, other, 'reader', gone);
  const published = await owned(gone);
  await publish(published);
  const foreign = await owned(other);
  const joined = await owned(other);
  await share(store.db, joined, gone, 'owner', other);

  const first = await eraseOwn(gone);
  const again = await eraseOwn(gone);

  assert.deepEqual(first, erased(2));
  assert.deepEqual(again, erased(0));
  assert.deepEqual(await existing([own, retired]), [false, false]);
  assert.deepEqual(await existing([shared, published, foreign, joined]), [
    true,
    true,
    true,
    true,
  ]);
  assert.deepEqual(await members(shared), [gone.userId, other.userId].sort());
  assert.deepEqual(await members(published), [gone.userId]);
});

test('DC-192 DC-181 of an adopted one the adopted edition stays, and no member', async () => {
  const gone = person('gone');
  const id = await owned(gone);
  const made = await commit(store.db, id, [create('a.md', 'taken words')], {
    owner: gone,
  });
  await store.db.transaction((tx) =>
    services.adoption.adoptCurrentEdition(tx, gone, randomUUID(), id),
  );

  const result = await eraseOwn(gone);

  assert.deepEqual(result, erased(1));
  assert.deepEqual(await members(id), []);
  const read = await store.db.transaction((tx) =>
    services.reading.readDocumentAt(tx, {
      ref: refOf(id, made.edition),
      documentId: made.at('a.md').documentId,
      authorize: () => Promise.resolve(),
    }),
  );
  assert.ok(read.kind === 'ok' && read.text === 'taken words');
});

test('DC-194 a call erases 100, says that more remain, and the next one finishes', async () => {
  const gone = person('gone');
  const ids: string[] = [];
  for (let made = 0; made < 101; made += 1) {
    ids.push(await owned(gone));
  }

  const results = [await eraseOwn(gone), await eraseOwn(gone)];

  assert.deepEqual(results, [erased(100, true), erased(1)]);
  assert.equal((await existing(ids)).includes(true), false);
});

test('DC-194 a call for one collection erases one and says that more remain', async () => {
  const gone = person('gone');
  const ids = [await owned(gone), await owned(gone)].sort();
  const one = () =>
    services.ownCollections.eraseOwnCollections(store.db, gone, 1);

  const first = await one();
  const afterFirst = await existing(ids);
  const second = await one();

  assert.deepEqual(first, erased(1, true));
  assert.deepEqual(afterFirst, [false, true]);
  assert.deepEqual(second, erased(1));
  assert.deepEqual(await existing(ids), [false, false]);
});

test('DC-195 DC-182 one in use ends the call there: it stays whole, the earlier ones are gone, the later ones wait', async () => {
  const gone = person('gone');
  const ids = [await owned(gone), await owned(gone), await owned(gone)].sort();
  const [before = '', held = '', after = ''] = ids;
  await referTo(held);

  const results = [await eraseOwn(gone), await eraseOwn(gone)];

  assert.deepEqual(results, [
    { kind: 'in_use', erased: 1 },
    { kind: 'in_use', erased: 0 },
  ]);
  assert.deepEqual(await existing([before, held, after]), [false, true, true]);
  assert.deepEqual(await members(held), [gone.userId]);
});

test('DC-193 DC-75 of two calls at once one erases the collection and the other finds it gone', async () => {
  const gone = person('gone');
  const id = await owned(gone);

  const results = await inLineForRoot(
    store.fx,
    id,
    () => eraseOwn(gone),
    () => eraseOwn(gone),
  );

  assert.deepEqual(results, [erased(1), erased(0)]);
  assert.equal(await exists(id), false);
});

test('DC-193 a member who is added between the finding and the erasing keeps the collection', async () => {
  const [gone, joining] = [person('gone'), person('joining')];
  const id = await owned(gone);

  // The new membership is not committed when the call finds the collection, and is when it has
  // the lock: both wait for the root, the membership first.
  const [, result] = await inLineForRoot(
    store.fx,
    id,
    () => share(store.db, id, joining, 'reader', gone),
    () => eraseOwn(gone),
  );

  assert.deepEqual(result, erased(0));
  assert.deepEqual(await members(id), [gone.userId, joining.userId].sort());
});

test('DC-193 a membership that comes behind the erasure finds nothing', async () => {
  const [gone, joining] = [person('gone'), person('joining')];
  const id = await owned(gone);

  const [result, added] = await inLineForRoot(
    store.fx,
    id,
    () => eraseOwn(gone),
    () =>
      services.collections.setRole(store.db, gone, {
        collectionId: id,
        operationId: randomUUID(),
        userId: joining.userId,
        role: 'reader',
      }),
  );

  assert.deepEqual(result, erased(1));
  assert.deepEqual(added, { kind: 'not_available' });
});

test('DC-193 a publication that commits between the finding and the erasing keeps the collection', async () => {
  const gone = person('gone');
  const id = await owned(gone);
  // No operation publishes yet, so a session of the test does.
  const publisher = await store.fx.openClient('owner');
  await publisher.query('BEGIN');
  await publisher.query(
    `
      UPDATE document_collection
      SET
        is_public = TRUE
      WHERE
        id = $1
    `,
    [id],
  );

  const erasing = eraseOwn(gone);
  await store.fx.waitUntilBlocked(1);
  await publisher.query('COMMIT');

  assert.deepEqual(await erasing, erased(0));
  assert.equal(await exists(id), true);
});
