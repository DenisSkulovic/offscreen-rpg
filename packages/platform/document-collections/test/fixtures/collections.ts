// What the integration cases share: a database for the file, and collections written and read
// through the services themselves.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll } from 'vitest';
import { sql } from 'drizzle-orm';
import type { Assume, SQL } from 'drizzle-orm';
import type { QueryResultRow } from 'pg';
import type { Db } from '@offscreen/db';
import { createTestDatabase } from '@offscreen/db/test-database';
import type { TestDatabase } from '@offscreen/db/test-database';
import {
  createDocumentCollectionServices,
  prepareManagedEdition,
} from '../../src/index.js';
import type {
  EditionRef,
  EditResult,
  PreparedManagedEdition,
} from '../../src/index.js';
import type { GrantResult } from '../../src/collections/collection.types.js';
import { must } from './must.js';

interface Actor {
  readonly userId: string;
}

interface Manager {
  readonly scopeId: string;
  readonly actorId: string;
}

type Committed = Extract<EditResult, { readonly kind: 'committed' }>;

/** A committed edition, whose changed versions are found by path. */
interface CommittedEdition extends Committed {
  readonly at: (path: string) => Change;
}

interface Store {
  readonly fx: TestDatabase;
  readonly db: Db;
  readonly rows: <T extends Record<string, unknown>>(
    query: SQL,
  ) => Promise<Assume<T, QueryResultRow>[]>;
  readonly count: (from: SQL) => Promise<number>;
}

interface Change {
  readonly documentId: string;
  readonly versionId: string;
}

export const services = createDocumentCollectionServices();

export const NOT_AVAILABLE = { kind: 'not_available' };

export const alice = person('alice');

export function allow(): Promise<void> {
  return Promise.resolve();
}

/** An account no other case has, so no case sees what another left. */
export function person(name: string): Actor {
  return {
    userId: `${name}-${randomUUID()}`,
  };
}

/** One database for the cases of a file, made before the first and removed after the last. */
export function useDatabase(): Store {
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
    async rows<T extends Record<string, unknown>>(
      query: SQL,
    ): Promise<Assume<T, QueryResultRow>[]> {
      const { rows } = await this.db.execute<T>(query);
      return rows;
    },
    async count(from: SQL): Promise<number> {
      const [row] = await this.rows<{ total: number }>(
        sql`
          SELECT
            count(*)::int AS total
          FROM
            ${from}
        `,
      );
      return must(row).total;
    },
  };
}

export function refOf(collectionId: string, edition: number): EditionRef {
  return {
    collectionId,
    edition,
  };
}

export function create(
  path: string,
  body: string,
  extra: { title?: string; labels?: string[] } = {},
): Record<string, unknown> {
  return {
    kind: 'create',
    path,
    title: path,
    mediaType: 'text/markdown',
    body,
    ...extra,
  };
}

export function change(
  { documentId, versionId }: Change,
  fields: { path?: string; title?: string; body?: string },
): Record<string, unknown> {
  return {
    kind: 'update',
    documentId,
    expectedVersionId: versionId,
    ...fields,
  };
}

export function remove({
  documentId,
  versionId,
}: Change): Record<string, unknown> {
  return {
    kind: 'remove',
    documentId,
    expectedVersionId: versionId,
  };
}

export function committed(result: EditResult): CommittedEdition {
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
  const result = await services.collections.createCollection(db, owner, {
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
): Promise<void> {
  const result = await services.collections.setRole(db, owner, {
    collectionId,
    operationId: randomUUID(),
    userId: member.userId,
    role,
  });
  assert.equal(result.kind, 'grant-added');
}

export function revoke(
  db: Db,
  collectionId: string,
  member: Actor,
): Promise<GrantResult> {
  return services.collections.revokeRole(db, alice, {
    collectionId,
    operationId: randomUUID(),
    userId: member.userId,
  });
}

/** One batch on the collection's current edition, whatever comes of it. */
export async function attempt(
  db: Db,
  collectionId: string,
  changes: readonly unknown[],
  { owner = alice, title }: { owner?: Actor; title?: string } = {},
): Promise<EditResult> {
  const head = await services.members.readCurrentEdition(
    db,
    owner,
    collectionId,
  );
  assert.ok(head.kind === 'ok', JSON.stringify(head));
  return await services.writing.applyBatch(db, owner, {
    collectionId,
    operationId: randomUUID(),
    baseEdition: head.edition,
    changes,
    ...(title === undefined ? {} : { title }),
  });
}

export async function commit(
  ...args: Parameters<typeof attempt>
): Promise<CommittedEdition> {
  return committed(await attempt(...args));
}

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
): PreparedManagedEdition {
  const result = prepareManagedEdition(manager, {
    collectionId,
    operationId: randomUUID(),
    baseEdition,
    changes,
  });
  assert.ok(result.kind === 'ok');
  return result.prepared;
}
