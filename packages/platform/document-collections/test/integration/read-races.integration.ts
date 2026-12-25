// Reads that overlap a revocation or an edit of the collection they read. Requires DB_TEST_ADMIN_URL.
import assert from 'node:assert/strict';
import { test } from 'vitest';
import { sql } from 'drizzle-orm';
import type { Tx } from '@offscreen/db';
import type { EditionRef } from '../../src/index.js';
import {
  allow,
  change,
  commit,
  create,
  newCollection,
  NOT_AVAILABLE,
  person,
  refOf,
  revoke,
  services,
  share,
  useDatabase,
} from '../fixtures/collections.js';
import { runGrep } from '../fixtures/grep.js';
import { must } from '../fixtures/must.js';
import { sqlErrorCode } from '../fixtures/sql-error.js';

const store = useDatabase();

/** A collection of one document that `bob` may read. */
async function sharedCollection() {
  const bob = person('bob');
  const id = await newCollection(store.db);
  const doc = (await commit(store.db, id, [create('a.md', 'first')])).at(
    'a.md',
  );
  await share(store.db, id, bob, 'reader');
  /** What a consumer's own authorization does: it locks the member's grant, or refuses. */
  const lockGrant = async (tx: Tx) => {
    const { rows } = await tx.execute(
      sql`
SELECT
  1
FROM
  collection_grant
WHERE
  collection_id = ${id}
  AND user_id = ${bob.userId}
FOR share
`,
    );
    if (rows.length === 0) {
      throw new Error('refused');
    }
  };
  const mount = (authorize: (tx: Tx) => Promise<void>) =>
    services.mountEdition(store.db, { edition: refOf(id, 1), authorize });
  return { id, bob, doc, lockGrant, mount };
}

/** Removes the search text of an edition's documents, as an edit does, once the read waits for `table`. */
async function editedDuring<T>(
  table: string,
  start: (ref: EditionRef) => Promise<T>,
): Promise<T> {
  const id = await newCollection(store.db);
  await commit(store.db, id, [
    create('a.md', 'the old lantern'),
    create('b.md', 'an old lantern'),
  ]);
  const edit = await store.fx.openClient('owner');
  try {
    await edit.query('BEGIN');
    await edit.query(`LOCK TABLE ${table} IN ACCESS EXCLUSIVE MODE`);
    const reading = start(refOf(id, 1));
    await store.fx.waitUntilBlocked();
    await edit.query(
      `
        DELETE FROM collection_search_text
        WHERE
          collection_id = $1
      `,
      [id],
    );
    await edit.query('COMMIT');
    return await reading;
  } finally {
    await edit.end();
  }
}

test('DC-74 a revocation waits for an admitted filesystem read and refuses every read admitted after it commits', async () => {
  const { id, bob, lockGrant, mount } = await sharedCollection();
  let revoked = false;
  let revocation: Promise<unknown> | undefined;
  const files = mount(async (tx) => {
    await lockGrant(tx);
    revocation = revoke(store.db, id, bob).finally(() => {
      revoked = true;
    });
    await store.fx.waitUntilBlocked();
    assert.equal(revoked, false, 'the revocation waits for the read');
  });
  assert.equal(await files.readFile('/a.md'), 'first');
  await must(revocation);
  await assert.rejects(mount(lockGrant).readFile('/a.md'), /refused/);
});

test('DC-74 an ordinary read racing a revocation never returns content committed after the revocation', async () => {
  const { id, bob, doc } = await sharedCollection();
  const revoking = await store.fx.openClient('runtime');
  try {
    await revoking.query('BEGIN');
    await revoking.query(
      `
        DELETE FROM collection_grant
        WHERE
          collection_id = $1
          AND user_id = $2
      `,
      [id, bob.userId],
    );
    // An edit commits after the revocation began, so bob must never see it.
    const edited = await commit(store.db, id, [
      change(doc, { body: 'after the revocation' }),
    ]);
    const read = services.members.readDocument(store.db, bob, {
      ref: refOf(id, edited.edition),
      documentId: doc.documentId,
    });
    await store.fx.waitUntilBlocked();
    await revoking.query('COMMIT');
    assert.deepEqual(await read, NOT_AVAILABLE);
  } finally {
    await revoking.end();
  }
});

test.each([
  {
    read: 'search',
    run: (
      { id }: { id: string },
      authorize: (tx: Tx) => Promise<void>,
    ): Promise<unknown> =>
      services.search.searchDocuments(store.db, refOf(id, 1), {
        query: 'first',
        mode: 'content',
        limit: 10,
        authorize,
      }),
  },
  {
    read: 'filesystem read',
    run: (
      { mount }: Awaited<ReturnType<typeof sharedCollection>>,
      authorize: (tx: Tx) => Promise<void>,
    ): Promise<unknown> => mount(authorize).readFile('/a.md'),
  },
])(
  'DC-74 a $read whose snapshot is older than a revocation is tried once more, and then refused',
  async ({ run }) => {
    const shared = await sharedCollection();
    const failures: (string | undefined)[] = [];
    const authorize = async (tx: Tx) => {
      await tx.execute(sql`
SELECT
  1
`); // takes the snapshot
      if (failures.length === 0) {
        await revoke(store.db, shared.id, shared.bob);
      }
      await shared.lockGrant(tx).catch((error: unknown) => {
        failures.push(sqlErrorCode(error));
        throw error;
      });
    };
    await assert.rejects(run(shared, authorize), /refused/);
    assert.deepEqual(failures, ['40001', undefined]);
  },
);

test('DC-77 a search answers from one snapshot when an edit removes the search text it is about to read', async () => {
  const found = await editedDuring('collection_search_chunk', (ref) =>
    services.search.searchDocuments(store.db, ref, {
      query: 'lantern',
      mode: 'content',
      limit: 10,
      authorize: allow,
    }),
  );
  assert.ok(found.kind === 'ok' && found.incomplete === undefined);
  assert.deepEqual(found.items.map((i) => i.path).sort(), ['a.md', 'b.md']);
});

test('DC-77 a grep answers from one snapshot when an edit removes the search text it is about to read', async () => {
  const { results, incomplete } = await editedDuring(
    'collection_search_text',
    (ref) => runGrep(store.db, ref, { pattern: 'lantern' }),
  );
  assert.equal(incomplete, undefined);
  assert.deepEqual(
    results.map((r) => r.path),
    ['a.md', 'b.md'],
  );
});
