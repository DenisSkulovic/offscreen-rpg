import { randomUUID } from 'node:crypto';
import { and, eq, inArray, isNull, max, sql } from 'drizzle-orm';
import { chunkBounds, chunkTexts, type PreparedBody } from '../bodies.js';
import {
  collectionDocument,
  collectionDocumentVersion,
  collectionEdition,
  documentBody,
  documentSearchChunk,
} from '../db/tables.js';
import {
  FORBIDDEN,
  NOT_AVAILABLE,
  OPERATION_CONFLICT,
  RETIRED,
  canonicalDigest,
  findReceipt,
  insertReceipt,
  lockRoot,
  readGrantRole,
  type Actor,
  type Db,
  type Forbidden,
  type NotAvailable,
  type OperationConflict,
  type Retired,
  type Tx,
} from '../operations.js';
import {
  editDocumentSchema,
  prepareBatch,
  type PreparedBatch,
  type PreparedChange,
} from './changes.js';
import { pathSetCollision, type PathCollision } from './path.js';

export interface ChangedVersion {
  readonly documentId: string;
  readonly versionId: string;
  readonly path: string;
}

export type EditResult =
  | {
      readonly kind: 'committed';
      readonly edition: number;
      readonly replayed: boolean;
      /** Versions opened at the new edition (creates, updates, renames, restores). */
      readonly changed: readonly ChangedVersion[];
      /** Documents whose open interval ended at the new edition without a successor. */
      readonly removed: readonly string[];
    }
  | { readonly kind: 'no-op'; readonly replayed: boolean }
  | {
      readonly kind: 'conflict';
      readonly reason: 'base-edition' | 'version' | 'not-removed';
      readonly documentId?: string;
    }
  | { readonly kind: 'path-conflict'; readonly collision: PathCollision }
  | { readonly kind: 'invalid-input'; readonly issues: readonly string[] }
  | NotAvailable
  | Forbidden
  | Retired
  | OperationConflict;

/** Applies a typed batch as one edition. `input` is the BatchInput shape. */
export async function applyBatch(
  db: Db,
  actor: Actor,
  input: unknown,
): Promise<EditResult> {
  // 1. Validate and hash outside any transaction.
  const prepared = prepareBatch(input);
  if (prepared.kind === 'invalid-input') return prepared;
  const { batch } = prepared;
  const digest = canonicalDigest('edit-batch', actor, batch.digestInput);
  return db.transaction((tx) => commitEdit(tx, actor, batch, digest));
}

/** Replaces one document's body, conflicting only on that document's version. */
export async function editDocument(
  db: Db,
  actor: Actor,
  input: unknown,
): Promise<EditResult> {
  const parsed = editDocumentSchema.safeParse(input);
  if (!parsed.success) {
    return {
      kind: 'invalid-input',
      issues: parsed.error.issues.map(
        (i) => `${i.path.join('.')}: ${i.message}`,
      ),
    };
  }
  const { collectionId, operationId, documentId, expectedVersionId, body } =
    parsed.data;
  return applyBatch(db, actor, {
    collectionId,
    operationId,
    changes: [{ kind: 'update', documentId, expectedVersionId, body }],
  });
}

interface OpenVersion {
  documentId: string;
  versionId: string;
  path: string;
  title: string;
  mediaType: string;
  labels: string[];
  bodySha256: string;
}

interface NewVersion {
  documentId: string;
  path: string;
  title: string;
  mediaType: string;
  labels: string[];
  bodySha256: string;
}

type Plan =
  | {
      kind: 'plan';
      closes: OpenVersion[];
      opens: NewVersion[];
      creates: string[];
      bodies: PreparedBody[];
    }
  | Extract<EditResult, { kind: 'conflict' }>;

/** Who is writing: a named ordinary member, or a trusted manager of one managed scope. */
export type EditAccess =
  | { readonly kind: 'ordinary' }
  | { readonly kind: 'managed'; readonly scopeId: string };

/**
 * One locked edition write, shared by ordinary batches and managed publication. The
 * caller owns the transaction. A managed write never consults grants; its authority
 * is the exact managed root and scope, verified by the trusted caller.
 */
export async function commitEdit(
  tx: Tx,
  actor: Actor,
  batch: PreparedBatch,
  digest: string,
  access: EditAccess = { kind: 'ordinary' },
): Promise<EditResult> {
  const { collectionId, operationId } = batch;
  const action =
    access.kind === 'managed' ? 'publish-managed-edition' : 'edit-batch';

  // 1. Serialize every writer of this collection; hide absence and non-membership alike.
  const root = await lockRoot(tx, collectionId);
  if (root === undefined) return NOT_AVAILABLE;
  let role: Awaited<ReturnType<typeof readGrantRole>>;
  if (access.kind === 'ordinary') {
    if (root.mode !== 'ordinary') return NOT_AVAILABLE;
    role = await readGrantRole(tx, collectionId, actor.userId);
    if (role === undefined) return NOT_AVAILABLE;
  } else if (
    root.mode !== 'managed' ||
    root.managerScopeId !== access.scopeId
  ) {
    return NOT_AVAILABLE;
  }

  // 2. Replay by receipt: same digest returns the stored result.
  const receipt = await findReceipt(tx, collectionId, operationId);
  if (receipt !== undefined) {
    if (receipt.digest !== digest) return OPERATION_CONFLICT;
    if (receipt.resultKind === 'no-op')
      return { kind: 'no-op', replayed: true };
    if (
      receipt.resultKind !== 'edition-created' ||
      receipt.resultEdition === null
    )
      return OPERATION_CONFLICT;
    return readCommitted(tx, collectionId, receipt.resultEdition, true);
  }

  // 3. Fresh authorization: only an owner or editor of an active collection writes.
  if (access.kind === 'ordinary') {
    if (role === 'reader') return FORBIDDEN;
    if (root.retiredAt !== null) return RETIRED;
  }

  // 4. CAS: the base edition (batches) and each document's expected version.
  const [head] = await tx
    .select({ edition: max(collectionEdition.edition) })
    .from(collectionEdition)
    .where(eq(collectionEdition.collectionId, collectionId));
  const headEdition = head?.edition ?? 0;
  if (batch.baseEdition !== undefined && batch.baseEdition !== headEdition)
    return { kind: 'conflict', reason: 'base-edition' };
  const openVersions = await loadOpenVersions(tx, collectionId);
  const plan = await planChanges(tx, collectionId, batch.changes, openVersions);
  if (plan.kind === 'conflict') return plan;

  // 5. Same-content edits are a no-op: no version, but a receipt. A managed batch with no
  //    changes at all is an intentional empty checkpoint and does advance the edition.
  if (
    batch.changes.length > 0 &&
    plan.closes.length === 0 &&
    plan.opens.length === 0
  ) {
    await insertReceipt(tx, {
      collectionId,
      operationId,
      actor,
      action,
      digest,
      resultKind: 'no-op',
    });
    return { kind: 'no-op', replayed: false };
  }

  // 6. Validate the final path set (rename swaps judged by result, file/ancestor collisions).
  const closing = new Set(plan.closes.map((version) => version.versionId));
  const finalPaths = [
    ...[...openVersions.values()]
      .filter((v) => !closing.has(v.versionId))
      .map((v) => v.path),
    ...plan.opens.map((v) => v.path),
  ];
  const collision = pathSetCollision(finalPaths);
  if (collision !== undefined) return { kind: 'path-conflict', collision };

  // 7. Bodies are immutable and deduplicated; chunk only newly inserted ones.
  await insertBodies(tx, plan.bodies);

  // 8. Receipt, edition, close the old intervals, then open the new ones.
  const edition = headEdition + 1;
  const title =
    batch.title ?? (await readEditionTitle(tx, collectionId, headEdition));
  await insertReceipt(tx, {
    collectionId,
    operationId,
    actor,
    action,
    digest,
    resultKind: 'edition-created',
    resultEdition: edition,
  });
  await tx
    .insert(collectionEdition)
    .values({ collectionId, edition, title, operationId });
  await closeIntervals(tx, collectionId, edition, plan.closes);
  if (plan.creates.length > 0)
    await tx
      .insert(collectionDocument)
      .values(plan.creates.map((id) => ({ id, collectionId })));
  if (plan.opens.length > 0) {
    await tx.insert(collectionDocumentVersion).values(
      plan.opens.map((version) => ({
        collectionId,
        documentId: version.documentId,
        fromEdition: edition,
        versionId: randomUUID(),
        path: version.path,
        title: version.title,
        mediaType: version.mediaType,
        labels: version.labels,
        bodySha256: version.bodySha256,
      })),
    );
  }
  return readCommitted(tx, collectionId, edition, false);
}

async function loadOpenVersions(
  tx: Tx,
  collectionId: string,
): Promise<Map<string, OpenVersion>> {
  const rows = await tx
    .select({
      documentId: collectionDocumentVersion.documentId,
      versionId: collectionDocumentVersion.versionId,
      path: collectionDocumentVersion.path,
      title: collectionDocumentVersion.title,
      mediaType: collectionDocumentVersion.mediaType,
      labels: collectionDocumentVersion.labels,
      bodySha256: collectionDocumentVersion.bodySha256,
    })
    .from(collectionDocumentVersion)
    .where(
      and(
        eq(collectionDocumentVersion.collectionId, collectionId),
        isNull(collectionDocumentVersion.toEdition),
      ),
    );
  return new Map(rows.map((row) => [row.documentId, row]));
}

/** Turns typed changes into intervals to close and open; refuses stale versions. */
async function planChanges(
  tx: Tx,
  collectionId: string,
  changes: readonly PreparedChange[],
  open: ReadonlyMap<string, OpenVersion>,
): Promise<Plan> {
  const plan: Extract<Plan, { kind: 'plan' }> = {
    kind: 'plan',
    closes: [],
    opens: [],
    creates: [],
    bodies: [],
  };
  for (const change of changes) {
    if (change.kind === 'create') {
      plan.creates.push(change.documentId);
      plan.opens.push({
        documentId: change.documentId,
        path: change.path,
        title: change.title,
        mediaType: change.mediaType,
        labels: change.labels,
        bodySha256: change.body.sha256,
      });
      plan.bodies.push(change.body);
      continue;
    }
    const current = open.get(change.documentId);
    if (change.kind === 'restore') {
      if (current !== undefined)
        return {
          kind: 'conflict',
          reason: 'not-removed',
          documentId: change.documentId,
        };
      const source = await readRetainedVersion(
        tx,
        collectionId,
        change.documentId,
        change.fromVersionId,
      );
      if (source === undefined)
        return {
          kind: 'conflict',
          reason: 'version',
          documentId: change.documentId,
        };
      plan.opens.push({ ...source, path: change.path ?? source.path });
      continue;
    }
    if (current === undefined || current.versionId !== change.expectedVersionId)
      return {
        kind: 'conflict',
        reason: 'version',
        documentId: change.documentId,
      };
    if (change.kind === 'remove') {
      plan.closes.push(current);
      continue;
    }
    const next: NewVersion = {
      documentId: current.documentId,
      path: change.path ?? current.path,
      title: change.title ?? current.title,
      mediaType: change.mediaType ?? current.mediaType,
      labels: change.labels ?? current.labels,
      bodySha256: change.body?.sha256 ?? current.bodySha256,
    };
    if (sameVersion(current, next)) continue;
    plan.closes.push(current);
    plan.opens.push(next);
    if (change.body !== undefined) plan.bodies.push(change.body);
  }
  return plan;
}

function sameVersion(current: OpenVersion, next: NewVersion): boolean {
  return (
    current.path === next.path &&
    current.title === next.title &&
    current.mediaType === next.mediaType &&
    current.bodySha256 === next.bodySha256 &&
    current.labels.length === next.labels.length &&
    current.labels.every((label, index) => label === next.labels[index])
  );
}

/** The explicit version, or the last retained one, of a currently removed document. */
async function readRetainedVersion(
  tx: Tx,
  collectionId: string,
  documentId: string,
  versionId: string | undefined,
): Promise<NewVersion | undefined> {
  const [row] = await tx
    .select({
      documentId: collectionDocumentVersion.documentId,
      path: collectionDocumentVersion.path,
      title: collectionDocumentVersion.title,
      mediaType: collectionDocumentVersion.mediaType,
      labels: collectionDocumentVersion.labels,
      bodySha256: collectionDocumentVersion.bodySha256,
    })
    .from(collectionDocumentVersion)
    .where(
      and(
        eq(collectionDocumentVersion.collectionId, collectionId),
        eq(collectionDocumentVersion.documentId, documentId),
        versionId === undefined
          ? undefined
          : eq(collectionDocumentVersion.versionId, versionId),
      ),
    )
    .orderBy(sql`${collectionDocumentVersion.fromEdition} desc`)
    .limit(1);
  return row;
}

/**
 * Inserts bodies idempotently. Only a newly inserted body gets chunk rows, built from
 * the stored text in SQL (`substr` by code point), so a body is never refused for search.
 */
async function insertBodies(
  tx: Tx,
  bodies: readonly PreparedBody[],
): Promise<void> {
  const distinct = [
    ...new Map(bodies.map((body) => [body.sha256, body])).values(),
  ];
  if (distinct.length === 0) return;
  const inserted = await tx
    .insert(documentBody)
    .values(
      distinct.map((b) => ({
        sha256: b.sha256,
        text: b.text,
        utf8Bytes: b.utf8Bytes,
      })),
    )
    .onConflictDoNothing()
    .returning({ sha256: documentBody.sha256 });
  const fresh = new Set(inserted.map((row) => row.sha256));
  for (const body of distinct) {
    if (fresh.has(body.sha256)) await insertChunks(tx, body);
  }
}

/** Chunk rows are written in bounded statements so each stays inside the statement timeout. */
const CHUNK_INSERT_BATCH = 128;

async function insertChunks(tx: Tx, body: PreparedBody): Promise<void> {
  const bounds = chunkBounds(body.text);
  const texts = chunkTexts(body.text, bounds);
  for (let from = 0; from < bounds.length; from += CHUNK_INSERT_BATCH) {
    const rows = bounds
      .slice(from, from + CHUNK_INSERT_BATCH)
      .map((bound, offset) => ({
        ordinal: from + offset,
        startCp: bound.startCp,
        endCp: bound.endCp,
        text: texts[from + offset] ?? '',
      }));
    await tx.execute(sql`
      insert into ${documentSearchChunk} (body_sha256, chunk_ordinal, start_cp, end_cp, tsv)
      select ${body.sha256}, c.ordinal, c.start_cp, c.end_cp, to_tsvector('simple', c.chunk)
      from unnest(
        array[${sql.join(
          rows.map((r) => sql`${r.ordinal}`),
          sql`, `,
        )}]::integer[],
        array[${sql.join(
          rows.map((r) => sql`${r.startCp}`),
          sql`, `,
        )}]::integer[],
        array[${sql.join(
          rows.map((r) => sql`${r.endCp}`),
          sql`, `,
        )}]::integer[],
        array[${sql.join(
          rows.map((r) => sql`${r.text}`),
          sql`, `,
        )}]::text[]
      ) as c(ordinal, start_cp, end_cp, chunk)`);
  }
}

async function readEditionTitle(
  tx: Tx,
  collectionId: string,
  edition: number,
): Promise<string> {
  const [row] = await tx
    .select({ title: collectionEdition.title })
    .from(collectionEdition)
    .where(
      and(
        eq(collectionEdition.collectionId, collectionId),
        eq(collectionEdition.edition, edition),
      ),
    );
  if (row === undefined) throw new Error('Head edition is missing');
  return row.title;
}

/** Closes each open interval once; any miss means the lock protocol was bypassed. */
async function closeIntervals(
  tx: Tx,
  collectionId: string,
  edition: number,
  closes: readonly OpenVersion[],
): Promise<void> {
  if (closes.length === 0) return;
  const closed = await tx
    .update(collectionDocumentVersion)
    .set({ toEdition: edition })
    .where(
      and(
        eq(collectionDocumentVersion.collectionId, collectionId),
        inArray(
          collectionDocumentVersion.versionId,
          closes.map((v) => v.versionId),
        ),
        isNull(collectionDocumentVersion.toEdition),
      ),
    )
    .returning({ versionId: collectionDocumentVersion.versionId });
  if (closed.length !== closes.length)
    throw new Error('Open interval was not closed exactly once');
}

/** The result of an edition, read back identically for a fresh commit and a replay. */
async function readCommitted(
  tx: Tx,
  collectionId: string,
  edition: number,
  replayed: boolean,
): Promise<EditResult> {
  const changed = await tx
    .select({
      documentId: collectionDocumentVersion.documentId,
      versionId: collectionDocumentVersion.versionId,
      path: collectionDocumentVersion.path,
    })
    .from(collectionDocumentVersion)
    .where(
      and(
        eq(collectionDocumentVersion.collectionId, collectionId),
        eq(collectionDocumentVersion.fromEdition, edition),
      ),
    );
  const ended = await tx
    .select({ documentId: collectionDocumentVersion.documentId })
    .from(collectionDocumentVersion)
    .where(
      and(
        eq(collectionDocumentVersion.collectionId, collectionId),
        eq(collectionDocumentVersion.toEdition, edition),
      ),
    );
  const reopened = new Set(changed.map((version) => version.documentId));
  const removed = ended
    .map((row) => row.documentId)
    .filter((id) => !reopened.has(id));
  return { kind: 'committed', edition, replayed, changed, removed };
}
