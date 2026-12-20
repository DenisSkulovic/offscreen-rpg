import { randomUUID } from 'node:crypto';
import { storedText } from '@offscreen/text-versioning/db';
import {
  prepareText,
  putTexts,
  liveTextsByDigest,
} from '@offscreen/text-versioning/store';
import { and, eq, inArray, isNull, max, sql } from 'drizzle-orm';
import type { Db, Tx } from '@offscreen/db';
import type { PreparedBody } from '../bodies.js';
import {
  collectionDocument,
  collectionDocumentVersion,
  collectionEdition,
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
  type Forbidden,
  type NotAvailable,
  type OperationConflict,
  type Retired,
} from '../operations.js';
import {
  editDocumentSchema,
  prepareBatch,
  type PreparedBatch,
  type PreparedChange,
} from './changes.js';
import { readBodies } from '../read-bodies.js';
import { ensureIndexed, pruneIndexed } from '../search/indexed-text.js';
import { pathSetCollision, type PathCollision } from './path.js';

interface ChangedVersion {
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
  if (prepared.kind === 'invalid-input') {
    return prepared;
  }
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
  bodyTextId: string;
  bodyDigest: string;
}

/** A version to open; `bodyTextId` is absent while its body is not stored yet. */
interface NewVersion {
  documentId: string;
  path: string;
  title: string;
  mediaType: string;
  labels: string[];
  bodyDigest: string;
  bodyTextId?: string;
}

/** A body to store, with the stored text of the version it replaces (its delta base) when it has one. */
interface PlannedBody {
  body: PreparedBody;
  baseTextId?: string;
}

type Plan =
  | {
      kind: 'plan';
      closes: OpenVersion[];
      opens: NewVersion[];
      creates: string[];
      bodies: PlannedBody[];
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
  if (root === undefined) {
    return NOT_AVAILABLE;
  }
  let role: Awaited<ReturnType<typeof readGrantRole>>;
  if (access.kind === 'ordinary') {
    if (root.mode !== 'ordinary') {
      return NOT_AVAILABLE;
    }
    role = await readGrantRole(tx, collectionId, actor.userId);
    if (role === undefined) {
      return NOT_AVAILABLE;
    }
  } else if (
    root.mode !== 'managed' ||
    root.managerScopeId !== access.scopeId
  ) {
    return NOT_AVAILABLE;
  }

  // 2. Replay by receipt: same digest returns the stored result.
  const receipt = await findReceipt(tx, collectionId, operationId);
  if (receipt !== undefined) {
    if (receipt.digest !== digest) {
      return OPERATION_CONFLICT;
    }
    if (receipt.resultKind === 'no-op') {
      return { kind: 'no-op', replayed: true };
    }
    if (
      receipt.resultKind !== 'edition-created' ||
      receipt.resultEdition === null
    ) {
      return OPERATION_CONFLICT;
    }
    return readCommitted(tx, collectionId, receipt.resultEdition, true);
  }

  // 3. Fresh authorization: only an owner or editor of an active collection writes.
  if (access.kind === 'ordinary') {
    if (role === 'reader') {
      return FORBIDDEN;
    }
    if (root.retiredAt !== null) {
      return RETIRED;
    }
  }
  // Only a single existing-document edit may omit the base (LIB E1 §4). Checked after the
  // receipt, so a baseless batch committed before this rule still replays.
  if (batch.baseEdition === undefined && !isSingleDocumentEdit(batch)) {
    return {
      kind: 'invalid-input',
      issues: [
        'baseEdition: required unless the batch edits one existing document',
      ],
    };
  }

  // 4. CAS: the base edition and each document's expected version.
  const [head] = await tx
    .select({ edition: max(collectionEdition.edition) })
    .from(collectionEdition)
    .where(eq(collectionEdition.collectionId, collectionId));
  const headEdition = head?.edition ?? 0;
  if (batch.baseEdition !== undefined && batch.baseEdition !== headEdition) {
    return { kind: 'conflict', reason: 'base-edition' };
  }
  const openVersions = await loadOpenVersions(tx, collectionId);
  const plan = await planChanges(tx, collectionId, batch.changes, openVersions);
  if (plan.kind === 'conflict') {
    return plan;
  }

  // 5. Same-content edits under the same title are a no-op: no version, but a receipt. A
  //    managed batch with no changes at all is an intentional empty checkpoint and does
  //    advance the edition.
  const headTitle = await readEditionTitle(tx, collectionId, headEdition);
  const title = batch.title ?? headTitle;
  if (
    batch.changes.length > 0 &&
    plan.closes.length === 0 &&
    plan.opens.length === 0 &&
    title === headTitle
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
  if (collision !== undefined) {
    return { kind: 'path-conflict', collision };
  }

  // 7. Bodies are immutable and deduplicated; an edit's body may delta against its predecessor.
  const storedIds = await storeBodies(tx, collectionId, plan.bodies);
  const opens = plan.opens.map((version) => ({
    ...version,
    bodyTextId: version.bodyTextId ?? storedIds.get(version.bodyDigest),
  }));

  // 8. Receipt, edition, close the old intervals, then open the new ones.
  const edition = headEdition + 1;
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
  if (plan.creates.length > 0) {
    await tx
      .insert(collectionDocument)
      .values(plan.creates.map((id) => ({ id, collectionId })));
  }
  if (opens.length > 0) {
    await tx.insert(collectionDocumentVersion).values(
      opens.map((version) => ({
        collectionId,
        documentId: version.documentId,
        fromEdition: edition,
        versionId: randomUUID(),
        path: version.path,
        title: version.title,
        mediaType: version.mediaType,
        labels: version.labels,
        bodyTextId: bodyTextIdOf(version),
      })),
    );
  }
  // 9. Search text follows the open versions: index what opened, prune what closed.
  const texts = new Map(
    plan.bodies.map(({ body }) => [body.sha256, body.text]),
  );
  const opened = new Map<string, string | undefined>(
    opens.map((v) => [bodyTextIdOf(v), texts.get(v.bodyDigest)]),
  );
  await ensureIndexed(tx, collectionId, opened);
  await pruneIndexed(tx, collectionId, [
    ...new Set(plan.closes.map((v) => v.bodyTextId)),
  ]);
  return readCommitted(tx, collectionId, edition, false);
}

/** A new version's stored body, which `storeBodies` has written before the version is. */
function bodyTextIdOf(version: { bodyTextId: string | undefined }): string {
  if (version.bodyTextId === undefined) {
    throw new Error('Version body was not stored');
  }
  return version.bodyTextId;
}

/**
 * Stores each distinct new body as a text of the collection, reusing an identical live one,
 * and returns the stored-text id of every body by digest. The root lock is held. A body edited
 * from another is stored as a delta against it when the store's chain policy allows.
 */
async function storeBodies(
  tx: Tx,
  collectionId: string,
  bodies: readonly PlannedBody[],
): Promise<Map<string, string>> {
  const distinct = [...new Map(bodies.map((b) => [b.body.sha256, b])).values()];
  const ids = await liveTextsByDigest(
    tx,
    collectionId,
    distinct.map(({ body }) => body.sha256),
  );
  const fresh = distinct.filter(({ body }) => !ids.has(body.sha256));
  const baseTexts = await readBodies(
    tx,
    collectionId,
    fresh.flatMap(({ baseTextId }) =>
      baseTextId === undefined ? [] : [baseTextId],
    ),
  );
  const prepared = await Promise.all(
    fresh.map(({ body, baseTextId }) => {
      const baseText =
        baseTextId === undefined ? undefined : baseTexts.get(baseTextId);
      return prepareText(
        body.text,
        baseTextId === undefined || baseText === undefined
          ? undefined
          : { id: baseTextId, text: baseText },
      );
    }),
  );
  const put = await putTexts(tx, collectionId, prepared);
  if (put.erased) {
    throw new Error('Collection content is erased');
  }
  fresh.forEach(({ body }, index) => {
    ids.set(body.sha256, put.ids[index] ?? '');
  });
  return ids;
}

/**
 * One update, rename or remove of an existing document and no edition title: the only batch
 * whose expected version is its whole precondition. A create, a restore or a title has no
 * version to compare, so it names the base edition.
 */
function isSingleDocumentEdit(batch: PreparedBatch): boolean {
  const [change, ...rest] = batch.changes;
  return (
    rest.length === 0 &&
    batch.title === undefined &&
    (change?.kind === 'update' || change?.kind === 'remove')
  );
}

/** The join of a version to its body, a stored text of the version's own collection. */
const bodyOf = (version: typeof collectionDocumentVersion) =>
  and(
    eq(storedText.scopeId, version.collectionId),
    eq(storedText.id, version.bodyTextId),
  );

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
      bodyTextId: collectionDocumentVersion.bodyTextId,
      bodyDigest: storedText.digest,
    })
    .from(collectionDocumentVersion)
    .innerJoin(storedText, bodyOf(collectionDocumentVersion))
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
        bodyDigest: change.body.sha256,
      });
      plan.bodies.push({ body: change.body });
      continue;
    }
    const current = open.get(change.documentId);
    if (change.kind === 'restore') {
      if (current !== undefined) {
        return {
          kind: 'conflict',
          reason: 'not-removed',
          documentId: change.documentId,
        };
      }
      const source = await readRetainedVersion(
        tx,
        collectionId,
        change.documentId,
        change.fromVersionId,
      );
      if (source === undefined) {
        return {
          kind: 'conflict',
          reason: 'version',
          documentId: change.documentId,
        };
      }
      plan.opens.push({ ...source, path: change.path ?? source.path });
      continue;
    }
    if (current?.versionId !== change.expectedVersionId) {
      return {
        kind: 'conflict',
        reason: 'version',
        documentId: change.documentId,
      };
    }
    if (change.kind === 'remove') {
      plan.closes.push(current);
      continue;
    }
    const newBody =
      change.body !== undefined && change.body.sha256 !== current.bodyDigest
        ? change.body
        : undefined;
    const next: NewVersion = {
      documentId: current.documentId,
      path: change.path ?? current.path,
      title: change.title ?? current.title,
      mediaType: change.mediaType ?? current.mediaType,
      labels: change.labels ?? current.labels,
      bodyDigest: newBody?.sha256 ?? current.bodyDigest,
      ...(newBody === undefined ? { bodyTextId: current.bodyTextId } : {}),
    };
    if (sameVersion(current, next)) {
      continue;
    }
    plan.closes.push(current);
    plan.opens.push(next);
    if (newBody !== undefined) {
      plan.bodies.push({ body: newBody, baseTextId: current.bodyTextId });
    }
  }
  return plan;
}

function sameVersion(current: OpenVersion, next: NewVersion): boolean {
  return (
    current.path === next.path &&
    current.title === next.title &&
    current.mediaType === next.mediaType &&
    current.bodyDigest === next.bodyDigest &&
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
      bodyTextId: collectionDocumentVersion.bodyTextId,
      bodyDigest: storedText.digest,
    })
    .from(collectionDocumentVersion)
    .innerJoin(storedText, bodyOf(collectionDocumentVersion))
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
  if (row === undefined) {
    throw new Error('Head edition is missing');
  }
  return row.title;
}

/** Closes each open interval once; any miss means the lock protocol was bypassed. */
async function closeIntervals(
  tx: Tx,
  collectionId: string,
  edition: number,
  closes: readonly OpenVersion[],
): Promise<void> {
  if (closes.length === 0) {
    return;
  }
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
  if (closed.length !== closes.length) {
    throw new Error('Open interval was not closed exactly once');
  }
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
