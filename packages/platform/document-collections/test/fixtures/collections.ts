// What the integration cases share: a database for the file, and collections written and read
// through the services themselves.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll } from 'vitest';
import { sql, type SQL } from 'drizzle-orm';
import type { Db } from '@offscreen/db';
import {
  createTestDatabase,
  type TestDatabase,
} from '@offscreen/db/test-database';
import {
  createDocumentCollectionServices,
  prepareManagedEdition,
  type EditionRef,
  type EditResult,
} from '../../src/index.js';
import { must } from './must.js';

export const services = createDocumentCollectionServices();

interface Actor {
  readonly userId: string;
}
interface Manager {
  readonly scopeId: string;
  readonly actorId: string;
}
interface Change {
  readonly documentId: string;
  readonly versionId: string;
}

export const NOT_AVAILABLE = { kind: 'not-available' };
export const allow = (): Promise<void> => Promise.resolve();
/** An account no other case has, so no case sees what another left. */
export const person = (name: string): Actor => ({
  userId: `${name}-${randomUUID()}`,
});
export const alice = person('alice');

/** One database for the cases of a file, made before the first and removed after the last. */
export function useDatabase() {
  let made: TestDatabase | undefined;
  beforeAll(async () => {
    made = await createTestDatabase();
  });
  afterAll(() => made?.close());
  return {
    get fx(): TestDatabase {
      return must(made, 'the test database');
    },
    get db(): Db {
      return this.fx.db;
    },
    async rows<T extends Record<string, unknown>>(query: SQL) {
      return (await this.db.execute<T>(query)).rows;
    },
    async count(from: SQL): Promise<number> {
      const [row] = await this.rows<{ n: number }>(
        sql`select count(*)::int n from ${from}`,
      );
      return must(row).n;
    },
  };
}

export const refOf = (collectionId: string, edition: number): EditionRef => ({
  collectionId,
  edition,
});

export const create = (
  path: string,
  body: string,
  extra: { title?: string; labels?: string[] } = {},
) => ({
  kind: 'create',
  path,
  title: path,
  mediaType: 'text/markdown',
  body,
  ...extra,
});
export const change = (
  { documentId, versionId }: Change,
  fields: { path?: string; title?: string; body?: string },
) => ({
  kind: 'update',
  documentId,
  expectedVersionId: versionId,
  ...fields,
});
export const remove = ({ documentId, versionId }: Change) => ({
  kind: 'remove',
  documentId,
  expectedVersionId: versionId,
});

export function committed(result: EditResult) {
  assert.equal(result.kind, 'committed', JSON.stringify(result));
  return {
    ...result,
    at: (path: string) =>
      must(
        result.changed.find((c) => c.path === path),
        path,
      ),
  };
}

export async function newCollection(
  db: Db,
  { owner = alice, title = 'Story' } = {},
): Promise<string> {
  const result = await services.collections.create(db, owner, {
    operationId: randomUUID(),
    title,
  });
  assert.equal(result.kind, 'created');
  return result.collectionId;
}

export async function share(
  db: Db,
  collectionId: string,
  member: Actor,
  role: 'owner' | 'editor' | 'reader',
  owner = alice,
) {
  const result = await services.collections.setRole(db, owner, {
    collectionId,
    operationId: randomUUID(),
    userId: member.userId,
    role,
  });
  assert.equal(result.kind, 'grant-added');
}

export const revoke = (db: Db, collectionId: string, member: Actor) =>
  services.collections.revoke(db, alice, {
    collectionId,
    operationId: randomUUID(),
    userId: member.userId,
  });

/** One batch on the collection's current edition, whatever comes of it. */
export async function attempt(
  db: Db,
  collectionId: string,
  changes: readonly unknown[],
  { owner = alice, title }: { owner?: Actor; title?: string } = {},
): Promise<EditResult> {
  const head = await services.members.getCurrentEdition(
    db,
    owner,
    collectionId,
  );
  assert.ok(head.kind === 'ok', JSON.stringify(head));
  return services.writing.applyBatch(db, owner, {
    collectionId,
    operationId: randomUUID(),
    baseEdition: head.edition,
    changes,
    ...(title === undefined ? {} : { title }),
  });
}

export const commit = async (...args: Parameters<typeof attempt>) =>
  committed(await attempt(...args));

/** The text of one document at an edition, as its owner reads it. */
export async function textAt(
  db: Db,
  ref: EditionRef,
  documentId: string,
): Promise<string> {
  const read = await services.members.readDocument(db, alice, {
    ref,
    documentId,
  });
  assert.ok(read.kind === 'ok', JSON.stringify(read));
  return read.text;
}

/** An empty collection of a consumer's own scope. */
export async function newManaged(db: Db, manager: Manager): Promise<string> {
  const created = await db.transaction((tx) =>
    services.managed.createCollection(tx, manager, {
      operationId: randomUUID(),
      title: 'Managed',
    }),
  );
  assert.ok(created.kind === 'created');
  return created.collectionId;
}

export function prepared(
  manager: Manager,
  collectionId: string,
  baseEdition: number,
  changes: readonly unknown[],
) {
  const result = prepareManagedEdition(manager, {
    collectionId,
    operationId: randomUUID(),
    baseEdition,
    changes,
  });
  assert.ok(result.kind === 'ok');
  return result.prepared;
}
