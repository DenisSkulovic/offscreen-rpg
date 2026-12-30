// Collections, their members and their catalogue on a real database. Requires DB_TEST_ADMIN_URL.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'vitest';
import { sql } from 'drizzle-orm';
import type {
  ListCollectionsOptions,
  ListCollectionsResult,
} from '../../src/index.js';
import {
  alice,
  attempt,
  commit,
  create,
  newCollection,
  NOT_AVAILABLE,
  person,
  refOf,
  services,
  share,
  textAt,
  useDatabase,
} from '../fixtures/collections.js';
import { inLineForRoot, inLineToCreate } from '../fixtures/in-line.js';

const store = useDatabase();

/** The collection's memberships as [user, role] pairs, read back from the table. */
async function members(collectionId: string): Promise<string[][]> {
  return (
    await store.rows<{ user_id: string; role: string }>(
      sql`
SELECT
  user_id,
  role
FROM
  collection_grant
WHERE
  collection_id = ${collectionId}
ORDER BY
  user_id
`,
    )
  ).map((row) => [row.user_id, row.role]);
}

async function catalogue(
  actor: typeof alice,
  options: ListCollectionsOptions,
): Promise<Extract<ListCollectionsResult, { readonly kind: 'ok' }>> {
  const page = await services.catalogue.listCollections(
    store.db,
    actor,
    options,
  );
  assert.ok(page.kind === 'ok', JSON.stringify(page));
  return page;
}

test('DC-1 DC-30 one creation sent twice at once makes one private collection with its creator as only Owner', async () => {
  const title = '😀'.repeat(200); // the longest one, in characters (DC-86)
  const input = { operationId: randomUUID(), title };
  const send = () =>
    services.collections.createCollection(store.db, alice, input);
  const [first, second] = await inLineToCreate(store.fx, send, send);
  assert.ok(first.kind === 'created');
  const { collectionId } = first;
  assert.deepEqual(second, { kind: 'created', collectionId, replayed: true });
  assert.deepEqual(await members(collectionId), [[alice.userId, 'owner']]);
  const head = await services.members.readCurrentEdition(
    store.db,
    alice,
    collectionId,
  );
  assert.ok(head.kind === 'ok');
  assert.deepEqual([head.edition, head.title], [0, title]);
});

test('DC-7 DC-75 two Owners who demote each other at once leave one Owner', async () => {
  const bob = person('bob');
  const id = await newCollection(store.db);
  await share(store.db, id, bob, 'owner');
  // Each demotion alone is legal; together they would leave no owner.
  const demote = (actor: typeof alice, member: typeof alice) => () =>
    services.collections.setRole(store.db, actor, {
      collectionId: id,
      operationId: randomUUID(),
      userId: member.userId,
      role: 'reader',
    });
  const [first, second] = await inLineForRoot(
    store.fx,
    id,
    demote(alice, bob),
    demote(bob, alice),
  );
  assert.equal(first.kind, 'grant-role-changed');
  assert.deepEqual(second, { kind: 'forbidden' });
  assert.deepEqual(await members(id), [
    [alice.userId, 'owner'],
    [bob.userId, 'reader'],
  ]);
});

test('DC-9 DC-104 a retired collection keeps its texts for its Owners, and other members read nothing until it is restored', async () => {
  const reader = person('reader');
  const id = await newCollection(store.db);
  await share(store.db, id, reader, 'reader');
  const made = await commit(store.db, id, [create('a.md', 'kept')]);
  const turn = (to: 'retireCollection' | 'restoreCollection') =>
    services.collections[to](store.db, alice, {
      collectionId: id,
      operationId: randomUUID(),
    });
  const ref = refOf(id, 1);
  const { documentId } = made.at('a.md');
  const asReader = () =>
    services.members.readDocument(store.db, reader, { ref, documentId });

  await turn('retireCollection');
  assert.equal(await textAt(store.db, ref, documentId), 'kept');
  assert.deepEqual(await asReader(), NOT_AVAILABLE);
  assert.deepEqual(await attempt(store.db, id, [create('b.md', 'new')]), {
    kind: 'retired',
  });

  await turn('restoreCollection');
  const read = await asReader();
  assert.ok(read.kind === 'ok' && read.text === 'kept');
});

test('DC-48 DC-104 the catalogue lists the active collections an actor owns or was given, at their current title', async () => {
  const [me, other] = [person('me'), person('other')];
  const mine = await newCollection(store.db, { owner: me, title: 'Alpha' });
  await commit(store.db, mine, [create('a.md', 'a')], {
    owner: me,
    title: 'Alpha two',
  });
  await services.collections.retireCollection(store.db, me, {
    collectionId: await newCollection(store.db, { owner: me }),
    operationId: randomUUID(),
  });
  const shared = await newCollection(store.db, { owner: other, title: 'Beta' });
  await share(store.db, shared, me, 'reader', other);
  await newCollection(store.db, { owner: other, title: 'Private' });

  assert.deepEqual((await catalogue(me, { scope: 'mine' })).items, [
    { collectionId: mine, edition: 1, title: 'Alpha two' },
  ]);
  assert.deepEqual((await catalogue(me, { scope: 'shared' })).items, [
    { collectionId: shared, edition: 0, title: 'Beta' },
  ]);
});

test('DC-48 DC-88 pages of a filtered catalogue lose and repeat nothing, also between equal titles', async () => {
  const me = person('me');
  const titled = async (title: string) => ({
    title,
    id: await newCollection(store.db, { owner: me, title }),
  });
  const twins = [await titled('Harbor'), await titled('Harbor')];
  const last = await titled('Old harbor of Harbors');
  await titled('Forest');
  const byId = twins.map(({ id }) => id).sort();

  const seen: string[] = [];
  let cursor: string | undefined;
  do {
    const page = await catalogue(me, {
      scope: 'mine',
      q: 'Harbor',
      limit: 1,
      ...(cursor === undefined ? {} : { cursor }),
    });
    seen.push(...page.items.map((item) => item.collectionId));
    cursor = page.nextCursor;
  } while (cursor !== undefined && seen.length < 10);
  assert.deepEqual(seen, [...byId, last.id]);
});

function leave(account: typeof alice): () => Promise<unknown> {
  return () => services.collections.leaveSharedCollections(store.db, account);
}

test('DC-168 a deleted account is taken out of every shared collection, also a retired one, and nobody becomes its Owner', async () => {
  const [gone, editor, reader] = [person('gone'), person('ed'), person('re')];
  const soleOwned = await newCollection(store.db, { owner: gone });
  await share(store.db, soleOwned, editor, 'editor', gone);
  const coOwned = await newCollection(store.db, { owner: editor });
  await share(store.db, coOwned, gone, 'owner', editor);
  const retired = await newCollection(store.db, { owner: gone });
  await share(store.db, retired, reader, 'reader', gone);
  await services.collections.retireCollection(store.db, gone, {
    collectionId: retired,
    operationId: randomUUID(),
  });
  const own = await newCollection(store.db, { owner: gone });

  const first = await leave(gone)();
  const again = await leave(gone)();

  const report = { more: false, onlyMemberOf: 1 };
  assert.deepEqual(first, { ...report, left: 3 });
  assert.deepEqual(again, { ...report, left: 0 });
  assert.deepEqual(await members(soleOwned), [[editor.userId, 'editor']]);
  assert.deepEqual(await members(coOwned), [[editor.userId, 'owner']]);
  assert.deepEqual(await members(retired), [[reader.userId, 'reader']]);
  assert.deepEqual(await members(own), [[gone.userId, 'owner']]);
});

test('DC-168 a public collection stays without any member', async () => {
  const gone = person('gone');
  const id = await newCollection(store.db, { owner: gone });
  await store.rows(
    sql`
UPDATE document_collection
SET
  is_public = TRUE
WHERE
  id = ${id}
`,
  );

  await leave(gone)();

  assert.deepEqual(await members(id), []);
  assert.equal(await store.count(sql`document_collection WHERE id = ${id}`), 1);
});

test('DC-168 DC-75 of two accounts that share only with each other and leave at once, the second keeps the collection as its own', async () => {
  const [first, second] = [person('one'), person('two')];
  const id = await newCollection(store.db, { owner: first });
  await share(store.db, id, second, 'owner', first);

  const results = await inLineForRoot(
    store.fx,
    id,
    leave(first),
    leave(second),
  );

  assert.deepEqual(results, [
    { left: 1, more: false, onlyMemberOf: 0 },
    { left: 0, more: false, onlyMemberOf: 1 },
  ]);
  assert.deepEqual(await members(id), [[second.userId, 'owner']]);
});
