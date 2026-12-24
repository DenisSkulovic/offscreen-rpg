// Collections, their members and their catalogue on a real database. Requires DB_TEST_ADMIN_URL.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'vitest';
import { sql } from 'drizzle-orm';
import type { ListCollectionsOptions } from '../../src/index.js';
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
const members = async (collectionId: string) =>
  (
    await store.rows<{ user_id: string; role: string }>(
      sql`select user_id, role from collection_grant where collection_id = ${collectionId} order by user_id`,
    )
  ).map((row) => [row.user_id, row.role]);

test('DC-1 DC-30 one creation sent twice at once makes one private collection with its creator as only Owner', async () => {
  const title = '😀'.repeat(200); // the longest one, in characters (DC-86)
  const input = { operationId: randomUUID(), title };
  const send = () => services.collections.create(store.db, alice, input);
  const [first, second] = await inLineToCreate(store.fx, send, send);
  assert.ok(first.kind === 'created');
  const { collectionId } = first;
  assert.deepEqual(second, { kind: 'created', collectionId, replayed: true });
  assert.deepEqual(await members(collectionId), [[alice.userId, 'owner']]);
  const head = await services.members.getCurrentEdition(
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

test('DC-9 a retired collection keeps its texts for its Owners, and other members read nothing until it is restored', async () => {
  const reader = person('reader');
  const id = await newCollection(store.db);
  await share(store.db, id, reader, 'reader');
  const made = await commit(store.db, id, [create('a.md', 'kept')]);
  const turn = (to: 'retire' | 'restore') =>
    services.collections[to](store.db, alice, {
      collectionId: id,
      operationId: randomUUID(),
    });
  const ref = refOf(id, 1);
  const { documentId } = made.at('a.md');
  const asReader = () =>
    services.members.readDocument(store.db, reader, { ref, documentId });

  await turn('retire');
  assert.equal(await textAt(store.db, ref, documentId), 'kept');
  assert.deepEqual(await asReader(), NOT_AVAILABLE);
  assert.deepEqual(await attempt(store.db, id, [create('b.md', 'new')]), {
    kind: 'retired',
  });

  await turn('restore');
  const read = await asReader();
  assert.ok(read.kind === 'ok' && read.text === 'kept');
});

const catalogue = async (
  actor: typeof alice,
  options: ListCollectionsOptions,
) => {
  const page = await services.collections.list(store.db, actor, options);
  assert.ok(page.kind === 'ok', JSON.stringify(page));
  return page;
};

test('DC-9 DC-48 the catalogue lists the active collections an actor owns or was given, at their current title', async () => {
  const [me, other] = [person('me'), person('other')];
  const mine = await newCollection(store.db, { owner: me, title: 'Alpha' });
  await commit(store.db, mine, [create('a.md', 'a')], {
    owner: me,
    title: 'Alpha two',
  });
  await services.collections.retire(store.db, me, {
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
