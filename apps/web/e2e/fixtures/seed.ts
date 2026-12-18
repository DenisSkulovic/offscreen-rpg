// W6-11 T01 step 6. Real package APIs only; no SQL inserts into product tables.
// Workbench designation has no producer on this branch (W6-10) and is deliberately not provided here.
import { randomUUID } from 'node:crypto';
import { loadFrom, must } from '../support/workspace';

interface Result {
  readonly kind: string;
}
interface Actor {
  readonly userId: string;
}

interface Collections {
  createCollection(
    db: unknown,
    actor: Actor,
    input: unknown,
  ): Promise<Result & { collectionId?: string }>;
  applyBatch(
    db: unknown,
    actor: Actor,
    input: unknown,
  ): Promise<Result & { edition?: number }>;
  setGrantRole(db: unknown, actor: Actor, input: unknown): Promise<Result>;
  revokeGrant(db: unknown, actor: Actor, input: unknown): Promise<Result>;
}

const collections = () =>
  loadFrom<Collections>(
    'packages/platform/document-collections',
    './dist/src/index.js',
    ['createCollection', 'applyBatch', 'setGrantRole', 'revokeGrant'],
  );

function expectKind<T extends Result>(result: T, ...kinds: string[]): T {
  if (!kinds.includes(result.kind)) {
    throw new Error(`seed refused: ${result.kind}`);
  }
  return result;
}

/**
 * A reference collection with `editions` editions (each adds one Markdown document).
 * `db` is the `db` of `openDatabase(state.fixtureDatabaseUrl)`.
 */
export async function seedCollection(
  db: unknown,
  ownerUserId: string,
  options: { title?: string; editions?: number } = {},
): Promise<{ collectionId: string; edition: number }> {
  const api = collections();
  const actor = { userId: ownerUserId };
  const created = expectKind(
    await api.createCollection(db, actor, {
      operationId: randomUUID(),
      title: options.title ?? 'E2E reference',
    }),
    'created',
  );
  const collectionId = must(created.collectionId, 'collection id');
  let edition = 0;
  for (let index = 1; index <= (options.editions ?? 1); index += 1) {
    const committed = expectKind(
      await api.applyBatch(db, actor, {
        collectionId,
        operationId: randomUUID(),
        baseEdition: edition,
        changes: [
          {
            kind: 'create',
            path: `entry-${String(index)}.md`,
            title: `Entry ${String(index)}`,
            mediaType: 'text/markdown',
            body: `# Entry ${String(index)}\n`,
          },
        ],
      }),
      'committed',
    );
    edition = must(committed.edition, 'committed edition');
  }
  return { collectionId, edition };
}

export async function setMember(
  db: unknown,
  ownerUserId: string,
  collectionId: string,
  userId: string,
  role: 'owner' | 'editor' | 'reader',
): Promise<void> {
  expectKind(
    await collections().setGrantRole(
      db,
      { userId: ownerUserId },
      {
        collectionId,
        operationId: randomUUID(),
        userId,
        role,
      },
    ),
    'grant-added',
    'grant-role-changed',
    'grant-unchanged',
  );
}

export async function revokeMember(
  db: unknown,
  ownerUserId: string,
  collectionId: string,
  userId: string,
): Promise<void> {
  expectKind(
    await collections().revokeGrant(
      db,
      { userId: ownerUserId },
      {
        collectionId,
        operationId: randomUUID(),
        userId,
      },
    ),
    'grant-revoked',
  );
}
