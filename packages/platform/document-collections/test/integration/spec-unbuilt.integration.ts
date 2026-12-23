// Specification tests of statements marked `(not built)` in REQUIREMENTS.md whose operation has no
// export yet: public current head (DC-10..DC-12, DC-49, DC-65), copy (DC-13..DC-15),
// story forks (DC-36..DC-38) and erasure (DC-66). Each is a node:test `todo` until conformance work
// builds it. The operation names and input and result shapes used here (setPublicVisibility, copyCollection, readCopySource, forkManagedCollection,
// eraseVersion) are PROVISIONAL until the conformance issue builds them; that issue adjusts the
// names and shapes and keeps the asserted outcomes. Requires DB_TEST_ADMIN_URL (disposable PostgreSQL only).
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, test } from 'node:test';
import { sql } from 'drizzle-orm';
import type { Db, Tx } from '@offscreen/db';
import * as collections from '../../src/index.js';
import {
  prepareManagedEdition,
  type EditResult,
  type ManagerContext,
  createDocumentCollectionServices,
} from '../../src/index.js';
import { must } from '../fixtures/must.js';
import { provision, type CollectionsFixture } from '../fixtures/postgres.js';

const { adoption } = createDocumentCollectionServices();

const snapshot = createDocumentCollectionServices();

let fx: CollectionsFixture | undefined;
let db: Db;
before(async () => {
  const provisioned = await provision();
  fx = provisioned;
  db = provisioned.runtime;
});
after(async () => {
  await fx?.cleanup();
});

interface Actor {
  readonly userId: string;
}
interface Result {
  readonly kind: string;
  readonly [key: string]: unknown;
}
function collectionIdOf(result: Result): string {
  const { collectionId } = result;
  assert.ok(typeof collectionId === 'string', JSON.stringify(result));
  return collectionId;
}
type Operation = (...args: unknown[]) => Promise<Result>;

/** Looks an operation up by name, so this file compiles before the operation exists. */
function operation(name: string): Operation {
  const found: unknown = Reflect.get(collections, name);
  assert.ok(typeof found === 'function', `${name} is not exported yet`);
  return (...args) => Promise.resolve(Reflect.apply(found, undefined, args));
}

const op = () => randomUUID();
const user = (name: string): Actor => ({
  userId: `${name}-${randomUUID().slice(0, 8)}`,
});
const NOT_AVAILABLE = { kind: 'not-available' };
const allow = (): Promise<void> => Promise.resolve();

const create = (path: string, body: string, extra: object = {}) => ({
  kind: 'create',
  path,
  title: path,
  mediaType: 'text/markdown',
  body,
  ...extra,
});

function committed(result: EditResult) {
  assert.ok(result.kind === 'committed', JSON.stringify(result));
  return result;
}

async function newCollection(owner: Actor, title = 'Story'): Promise<string> {
  const result = await createDocumentCollectionServices().collections.create(
    db,
    owner,
    {
      operationId: op(),
      title,
    },
  );
  assert.ok(result.kind === 'created', JSON.stringify(result));
  return result.collectionId;
}

async function headOf(actor: Actor, collectionId: string): Promise<number> {
  const head =
    await createDocumentCollectionServices().members.getCurrentEdition(
      db,
      actor,
      collectionId,
    );
  assert.ok(head.kind === 'ok', JSON.stringify(head));
  return head.edition;
}

async function commitAs(
  actor: Actor,
  collectionId: string,
  changes: unknown[],
): Promise<EditResult> {
  return createDocumentCollectionServices().writing.applyBatch(db, actor, {
    collectionId,
    operationId: op(),
    baseEdition: await headOf(actor, collectionId),
    changes,
  });
}

async function grant(
  owner: Actor,
  collectionId: string,
  member: Actor,
  role: 'owner' | 'editor' | 'reader',
): Promise<void> {
  const result = await createDocumentCollectionServices().collections.setRole(
    db,
    owner,
    {
      collectionId,
      operationId: op(),
      userId: member.userId,
      role,
    },
  );
  assert.equal(result.kind, 'grant-added');
}

const count = async (query: ReturnType<typeof sql>) =>
  Number((await db.execute<{ n: string }>(query)).rows[0]?.n);

const members = async (collectionId: string) =>
  (
    await db.execute<{ user_id: string; role: string }>(
      sql`select user_id, role from collection_grant where collection_id = ${collectionId} order by user_id`,
    )
  ).rows.map((row) => [row.user_id, row.role]);

const createdBy = (actor: Actor) =>
  count(
    sql`select count(*) n from document_collection where creator_user_id = ${actor.userId}`,
  );

const setVisibility = (
  owner: Actor,
  collectionId: string,
  visibility: 'public' | 'private',
  edition?: number,
) =>
  operation('setPublicVisibility')(db, owner, {
    collectionId,
    operationId: op(),
    visibility,
    ...(edition === undefined ? {} : { edition }),
  });

/** An active ordinary collection made public at its current edition. */
async function publicCollection(owner: Actor): Promise<string> {
  const id = await newCollection(owner, 'Public');
  committed(await commitAs(owner, id, [create('a.md', 'first')]));
  const made = await setVisibility(owner, id, 'public', 1);
  assert.equal(made.kind, 'visibility-changed', JSON.stringify(made));
  return id;
}

const copy = (actor: Actor, collectionId: string, edition: number) =>
  operation('copyCollection')(db, actor, {
    operationId: op(),
    source: { collectionId, edition },
  });

async function readAs(actor: Actor, collectionId: string, edition: number) {
  const listed = await createDocumentCollectionServices().members.listDocuments(
    db,
    actor,
    {
      ref: { collectionId, edition },
    },
  );
  return listed.kind === 'ok' ? listed.documents.map((d) => d.path) : listed;
}

async function retire(owner: Actor, collectionId: string): Promise<void> {
  const result = await createDocumentCollectionServices().collections.retire(
    db,
    owner,
    {
      collectionId,
      operationId: op(),
    },
  );
  assert.equal(result.kind, 'collection-retired', JSON.stringify(result));
}

// ---------------------------------------------------------------- public current head

test(
  'DC-10 an Owner makes the current edition public; naming a stale edition conflicts and stays private; withdrawal ends it',
  { todo: 'DC-10 not built' },
  async () => {
    const owner = user('owner');
    const stranger = user('stranger');
    const id = await newCollection(owner);
    committed(await commitAs(owner, id, [create('a.md', 'a')]));
    assert.equal(
      (await setVisibility(owner, id, 'public', 0)).kind,
      'conflict',
    );
    assert.deepEqual(await readAs(stranger, id, 1), NOT_AVAILABLE);
    assert.equal(
      (await setVisibility(owner, id, 'public', 1)).kind,
      'visibility-changed',
    );
    assert.deepEqual(await readAs(stranger, id, 1), ['a.md']);
    assert.equal(
      (await setVisibility(owner, id, 'private')).kind,
      'visibility-changed',
    );
    assert.deepEqual(await readAs(stranger, id, 1), NOT_AVAILABLE);
  },
);

test(
  'DC-11 any reader reads the current edition of a public collection, no other edition, and never edits',
  { todo: 'DC-11 not built' },
  async () => {
    const owner = user('owner');
    const stranger = user('stranger');
    const id = await publicCollection(owner);
    const second = committed(await commitAs(owner, id, [create('b.md', 'b')]));
    assert.equal(await headOf(stranger, id), second.edition);
    assert.deepEqual(await readAs(stranger, id, second.edition), [
      'a.md',
      'b.md',
    ]);
    const read = await createDocumentCollectionServices().members.readDocument(
      db,
      stranger,
      {
        ref: { collectionId: id, edition: second.edition },
        documentId: must(second.changed[0]).documentId,
      },
    );
    assert.ok(read.kind === 'ok' && read.text === 'b');
    assert.deepEqual(await readAs(stranger, id, 1), NOT_AVAILABLE);
    const edit = await createDocumentCollectionServices().writing.applyBatch(
      db,
      stranger,
      {
        collectionId: id,
        operationId: op(),
        baseEdition: second.edition,
        changes: [create('c.md', 'c')],
      },
    );
    assert.notEqual(edit.kind, 'committed');
    assert.equal(await headOf(owner, id), second.edition);
  },
);

test(
  'DC-12 withdrawing public reading refuses later public reads, adoptions and copies but keeps committed ones',
  { todo: 'DC-12 not built' },
  async () => {
    const owner = user('owner');
    const stranger = user('stranger');
    const id = await publicCollection(owner);
    const pin = { collectionId: id, edition: 1 };
    assert.equal(
      (
        await db.transaction((tx) =>
          adoption.requireAdoptableEdition(tx, stranger, pin),
        )
      ).kind,
      'ok',
    );
    const copied = await copy(stranger, id, 1);
    assert.equal(copied.kind, 'copied');
    assert.equal(
      (await setVisibility(owner, id, 'private')).kind,
      'visibility-changed',
    );

    assert.deepEqual(await readAs(stranger, id, 1), NOT_AVAILABLE);
    assert.deepEqual(
      await db.transaction((tx) =>
        adoption.requireAdoptableEdition(tx, stranger, pin),
      ),
      NOT_AVAILABLE,
    );
    assert.deepEqual(await copy(stranger, id, 1), NOT_AVAILABLE);
    // The committed copy and the adopted edition are unchanged.
    const copyId = collectionIdOf(copied);
    assert.deepEqual(
      await readAs(stranger, copyId, await headOf(stranger, copyId)),
      ['a.md'],
    );
    const adopted = await db.transaction((tx) =>
      snapshot.reading.listDocumentsAt(tx, { ref: pin, authorize: allow }),
    );
    assert.ok(adopted.kind === 'ok' && adopted.documents.length === 1);
  },
);

test(
  'DC-49 the catalogue lists active public collections for discovery',
  { todo: 'DC-49 not built' },
  async () => {
    const owner = user('owner');
    const stranger = user('stranger');
    const id = await publicCollection(owner);
    const page = await createDocumentCollectionServices().collections.list(
      db,
      stranger,
      { scope: 'public' },
    );
    assert.ok(page.kind === 'ok', JSON.stringify(page));
    assert.ok(page.items.some((item) => item.collectionId === id));
  },
);

test(
  'DC-65 a public reader adopts the current edition; a stale edition conflicts',
  { todo: 'DC-65 not built' },
  async () => {
    const owner = user('owner');
    const stranger = user('stranger');
    const id = await publicCollection(owner);
    const pin = { collectionId: id, edition: 1 };
    assert.deepEqual(
      await db.transaction((tx) =>
        adoption.requireAdoptableEdition(tx, stranger, pin),
      ),
      { kind: 'ok', pin },
    );
    committed(await commitAs(owner, id, [create('b.md', 'b')]));
    assert.equal(
      (
        await db.transaction((tx) =>
          adoption.requireAdoptableEdition(tx, stranger, pin),
        )
      ).kind,
      'conflict',
    );
  },
);

// ---------------------------------------------------------------- copy

test(
  'DC-13 a reader copies an exact edition into a new private collection with new identities and the copier as only Owner',
  { todo: 'DC-13 not built' },
  async () => {
    const owner = user('owner');
    const reader = user('reader');
    const id = await newCollection(owner);
    await grant(owner, id, reader, 'reader');
    const source = committed(
      await commitAs(owner, id, [
        create('notes/a.md', '﻿a\r\n', {
          title: 'A',
          mediaType: 'text/plain',
          labels: ['lore'],
        }),
      ]),
    );
    committed(await commitAs(owner, id, [create('later.md', 'not copied')]));

    const copied = await copy(reader, id, source.edition);
    assert.equal(copied.kind, 'copied', JSON.stringify(copied));
    const copyId = collectionIdOf(copied);
    assert.notEqual(copyId, id);
    assert.deepEqual(await members(copyId), [[reader.userId, 'owner']]);
    const head = await headOf(reader, copyId);
    const listed =
      await createDocumentCollectionServices().members.listDocuments(
        db,
        reader,
        {
          ref: { collectionId: copyId, edition: head },
        },
      );
    assert.ok(listed.kind === 'ok');
    assert.equal(listed.documents.length, 1);
    const doc = must(listed.documents[0]);
    assert.deepEqual(
      [doc.path, doc.title, doc.mediaType, doc.labels],
      ['notes/a.md', 'A', 'text/plain', ['lore']],
    );
    assert.notEqual(doc.documentId, must(source.changed[0]).documentId);
    const read = await createDocumentCollectionServices().members.readDocument(
      db,
      reader,
      {
        ref: { collectionId: copyId, edition: head },
        documentId: doc.documentId,
      },
    );
    assert.ok(read.kind === 'ok' && read.text === '﻿a\r\n');
  },
);

test(
  'DC-14 a copy carries no history, members or visibility; its source record is readable by its members only and grants nothing',
  { todo: 'DC-14 not built' },
  async () => {
    const owner = user('owner');
    const reader = user('reader');
    const stranger = user('stranger');
    const id = await newCollection(owner);
    await grant(owner, id, reader, 'reader');
    const first = committed(await commitAs(owner, id, [create('a.md', 'v1')]));
    const doc = must(first.changed[0]);
    const second = committed(
      await createDocumentCollectionServices().writing.applyBatch(db, owner, {
        collectionId: id,
        operationId: op(),
        changes: [
          {
            kind: 'update',
            documentId: doc.documentId,
            expectedVersionId: doc.versionId,
            body: 'v2',
          },
        ],
      }),
    );
    const copied = await copy(reader, id, second.edition);
    const copyId = collectionIdOf(copied);
    const head = await headOf(reader, copyId);
    const listed =
      await createDocumentCollectionServices().members.listDocuments(
        db,
        reader,
        {
          ref: { collectionId: copyId, edition: head },
        },
      );
    assert.ok(listed.kind === 'ok');
    const history =
      await createDocumentCollectionServices().members.listDocumentHistory(
        db,
        reader,
        {
          collectionId: copyId,
          documentId: must(listed.documents[0]).documentId,
        },
      );
    assert.ok(history.kind === 'ok' && history.versions.length === 1);
    assert.deepEqual(await members(copyId), [[reader.userId, 'owner']]);
    assert.deepEqual(
      await createDocumentCollectionServices().members.getCurrentEdition(
        db,
        stranger,
        copyId,
      ),
      NOT_AVAILABLE,
    );

    const readSource = operation('readCopySource');
    assert.deepEqual(await readSource(db, reader, copyId), {
      kind: 'ok',
      source: { collectionId: id, edition: second.edition },
    });
    assert.deepEqual(await readSource(db, stranger, copyId), NOT_AVAILABLE);
    // The record grants nothing on the source: the copier is still only a Reader there.
    assert.equal(
      (await commitAs(reader, id, [create('b.md', 'b')])).kind,
      'forbidden',
    );
  },
);

test(
  'DC-15 a copy of a missing, private, retired or managed source, or of a stale public edition, creates nothing',
  { todo: 'DC-15 not built' },
  async () => {
    const owner = user('owner');
    const stranger = user('stranger');
    const privateId = await newCollection(owner);
    const retiredId = await newCollection(owner);
    await grant(owner, retiredId, stranger, 'reader');
    await retire(owner, retiredId);
    const manager = { scopeId: `scope-${op()}`, actorId: 'play' };
    const managed = await db.transaction((tx) =>
      createDocumentCollectionServices().managed.createCollection(tx, manager, {
        operationId: op(),
        title: 'M',
      }),
    );
    assert.ok(managed.kind === 'created');
    const publicId = await publicCollection(owner);
    committed(await commitAs(owner, publicId, [create('b.md', 'b')]));

    for (const [collectionId, edition] of [
      [randomUUID(), 0],
      [privateId, 0],
      [retiredId, 0],
      [managed.collectionId, 0],
    ] as const) {
      assert.deepEqual(
        await copy(stranger, collectionId, edition),
        NOT_AVAILABLE,
      );
    }
    assert.equal((await copy(stranger, publicId, 1)).kind, 'conflict');
    assert.equal(await createdBy(stranger), 0);
  },
);

test(
  'DC-93 a copy of an edition over 5,000 documents is too-large and creates nothing',
  { todo: 'DC-93 not built' },
  async () => {
    const owner = user('owner');
    const id = await newCollection(owner);
    operation('copyCollection'); // before the seeding, which takes seconds
    // 20 batches of 251 changes: 5,020 documents, each batch within DC-85.
    for (let batch = 0; batch < 20; batch += 1) {
      committed(
        await commitAs(
          owner,
          id,
          Array.from({ length: 251 }, (_, n) =>
            create(
              `b${String(batch)}/d${String(n)}.md`,
              `${String(batch)}-${String(n)}`,
            ),
          ),
        ),
      );
    }
    assert.equal((await copy(owner, id, 20)).kind, 'too-large');
    assert.equal(await createdBy(owner), 1);
  },
);

// ---------------------------------------------------------------- story forks

async function managedSource() {
  const manager: ManagerContext = { scopeId: `story-${op()}`, actorId: 'play' };
  const created = await db.transaction((tx) =>
    createDocumentCollectionServices().managed.createCollection(tx, manager, {
      operationId: op(),
      title: 'Story',
    }),
  );
  assert.ok(created.kind === 'created');
  const publish = async (baseEdition: number, changes: unknown[]) => {
    const prepared = prepareManagedEdition(manager, {
      collectionId: created.collectionId,
      operationId: op(),
      baseEdition,
      changes,
    });
    assert.ok(prepared.kind === 'ok');
    return committed(
      await db.transaction((tx) =>
        createDocumentCollectionServices().managed.commitEdition(
          tx,
          manager,
          prepared.prepared,
        ),
      ),
    );
  };
  return { manager, collectionId: created.collectionId, publish };
}

const fork = (
  tx: Tx,
  manager: ManagerContext,
  input: { operationId: string; collectionId: string; edition: number },
) =>
  operation('forkManagedCollection')(tx, manager, {
    operationId: input.operationId,
    title: 'Fork',
    source: { collectionId: input.collectionId, edition: input.edition },
  });

const exactList = async (collectionId: string, edition: number) => {
  const listed = await db.transaction((tx) =>
    snapshot.reading.listDocumentsAt(tx, {
      ref: { collectionId, edition },
      authorize: allow,
    }),
  );
  return listed.kind === 'ok'
    ? listed.documents.map((d) => [d.documentId, d.versionId, d.path])
    : listed;
};

test(
  'DC-36 a fork reads exactly as its source up to the fork edition, with the same identities and edition numbers',
  { todo: 'DC-36 not built' },
  async () => {
    const source = await managedSource();
    await source.publish(0, [create('a.md', 'a')]);
    await source.publish(1, [create('b.md', 'b')]);
    await source.publish(2, [create('c.md', 'later')]);
    const forkScope = { scopeId: `fork-${op()}`, actorId: 'play' };
    const forked = await db.transaction((tx) =>
      fork(tx, forkScope, {
        operationId: op(),
        collectionId: source.collectionId,
        edition: 2,
      }),
    );
    assert.equal(forked.kind, 'created', JSON.stringify(forked));
    const forkId = collectionIdOf(forked);
    for (const edition of [0, 1, 2]) {
      assert.deepEqual(
        await exactList(forkId, edition),
        await exactList(source.collectionId, edition),
      );
    }
    assert.deepEqual(await exactList(forkId, 3), NOT_AVAILABLE);
  },
);

test(
  'DC-37 after a fork, a new edition of either collection never appears in the other',
  { todo: 'DC-37 not built' },
  async () => {
    const source = await managedSource();
    await source.publish(0, [create('a.md', 'a')]);
    const forkScope = { scopeId: `fork-${op()}`, actorId: 'play' };
    const forked = await db.transaction((tx) =>
      fork(tx, forkScope, {
        operationId: op(),
        collectionId: source.collectionId,
        edition: 1,
      }),
    );
    const forkId = collectionIdOf(forked);
    await source.publish(1, [create('source-only.md', 's')]);
    const prepared = prepareManagedEdition(forkScope, {
      collectionId: forkId,
      operationId: op(),
      baseEdition: 1,
      changes: [create('fork-only.md', 'f')],
    });
    assert.ok(prepared.kind === 'ok');
    committed(
      await db.transaction((tx) =>
        createDocumentCollectionServices().managed.commitEdition(
          tx,
          forkScope,
          prepared.prepared,
        ),
      ),
    );
    const paths = async (collectionId: string) => {
      const listed = await exactList(collectionId, 2);
      assert.ok(Array.isArray(listed));
      return listed.map(([, , path]) => path);
    };
    assert.deepEqual(await paths(source.collectionId), [
      'a.md',
      'source-only.md',
    ]);
    assert.deepEqual(await paths(forkId), ['a.md', 'fork-only.md']);
  },
);

test(
  'DC-38 a fork commits with the consumer transaction or not at all, refuses a missing source edition and replays',
  { todo: 'DC-38 not built' },
  async () => {
    const source = await managedSource();
    await source.publish(0, [create('a.md', 'a')]);
    const forkScope = { scopeId: `fork-${op()}`, actorId: 'play' };
    const forks = () =>
      count(
        sql`select count(*) n from document_collection where manager_scope_id = ${forkScope.scopeId}`,
      );
    const sentinel = new Error('rollback');
    await assert.rejects(
      db.transaction(async (tx) => {
        const made = await fork(tx, forkScope, {
          operationId: op(),
          collectionId: source.collectionId,
          edition: 1,
        });
        assert.equal(made.kind, 'created');
        throw sentinel;
      }),
      sentinel,
    );
    assert.equal(await forks(), 0);
    assert.deepEqual(
      await db.transaction((tx) =>
        fork(tx, forkScope, {
          operationId: op(),
          collectionId: source.collectionId,
          edition: 9,
        }),
      ),
      NOT_AVAILABLE,
    );
    assert.equal(await forks(), 0);
    const input = {
      operationId: op(),
      collectionId: source.collectionId,
      edition: 1,
    };
    const first = await db.transaction((tx) => fork(tx, forkScope, input));
    const again = await db.transaction((tx) => fork(tx, forkScope, input));
    assert.equal(first.kind, 'created');
    assert.equal(again.collectionId, first.collectionId);
    assert.equal(await forks(), 1);
  },
);

// ---------------------------------------------------------------- erasure

test(
  'DC-66 an erased version reads as erased at every edition holding it, substitutes nothing and leaves no searchable text',
  { todo: 'DC-66 not built' },
  async () => {
    const owner = user('owner');
    const id = await newCollection(owner);
    const marker = `erasable-${op()}`;
    const made = committed(await commitAs(owner, id, [create('a.md', marker)]));
    committed(await commitAs(owner, id, [create('b.md', 'b')]));
    const doc = must(made.changed[0]);
    const erased = await operation('eraseVersion')(db, {
      collectionId: id,
      documentId: doc.documentId,
      versionId: doc.versionId,
      operationId: op(),
    });
    assert.equal(erased.kind, 'erased', JSON.stringify(erased));
    for (const edition of [1, 2]) {
      const ref = { collectionId: id, edition };
      assert.deepEqual(
        await createDocumentCollectionServices().members.readDocument(
          db,
          owner,
          { ref, documentId: doc.documentId },
        ),
        { kind: 'erased' },
      );
      assert.deepEqual(
        await db.transaction((tx) =>
          snapshot.reading.readDocumentAt(tx, {
            ref,
            documentId: doc.documentId,
            authorize: allow,
          }),
        ),
        { kind: 'erased' },
      );
    }
    assert.equal(
      await count(
        sql`select count(*) n from collection_search_text where collection_id = ${id} and text like ${`%${marker}%`}`,
      ),
      0,
    );
  },
);
