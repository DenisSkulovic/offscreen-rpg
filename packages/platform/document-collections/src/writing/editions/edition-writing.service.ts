import { randomUUID } from 'node:crypto';
import type { Db, Tx } from '@offscreen/db';
import type { CollectionLockRepository } from '../../operations/collection-lock.repository.js';
import { canonicalDigest } from '../../operations/operation-digest.rules.js';
import type { OperationReceiptRepository } from '../../operations/operation-receipt.repository.js';
import {
  NOT_AVAILABLE,
  type Actor,
  type GrantRole,
  type LockedRoot,
} from '../../operations/operation.types.js';
import type { DocumentTextService } from '../../texts/document-text.service.js';
import { prepareBatch } from './batch.rules.js';
import { editDocumentSchema } from './changes.schema.js';
import type { PreparedBatch, PreparedChange } from './changes.types.js';
import {
  findPathCollision,
  isNoOpEdit,
  notRemovedConflict,
  planCreate,
  planCurrent,
  planRestore,
  requireBodyTextId,
  toCommittedResult,
} from './edit-plan.rules.js';
import type {
  Admission,
  ChangePlan,
  EditAccess,
  EditConflict,
  EditionWrite,
  EditPlan,
  EditResult,
  NewEdition,
  NewVersion,
  OpenVersion,
  WriteOperation,
} from './edit.types.js';
import type { EditionWriteRepository } from './edition-write.repository.js';
import {
  decideReplay,
  isManagedRootOf,
  refuseFreshWrite,
} from './write-admission.rules.js';

/**
 * Turns one batch of typed changes into the collection's next edition, for every writer: a
 * member in a transaction of its own, a manager in the caller's.
 */
export class EditionWritingService {
  constructor(
    private readonly locks: CollectionLockRepository,
    private readonly receipts: OperationReceiptRepository,
    private readonly editions: EditionWriteRepository,
    private readonly texts: Pick<
      DocumentTextService,
      'storeBodies' | 'ensureIndexed' | 'pruneIndexed'
    >,
  ) {}

  /** Applies a typed batch as one edition. `input` is the BatchInput shape. */
  async applyBatch(db: Db, actor: Actor, input: unknown): Promise<EditResult> {
    // Validate and hash outside any transaction.
    const prepared = prepareBatch(input);
    if (prepared.kind === 'invalid-input') {
      return prepared;
    }
    const { batch } = prepared;
    const digest = canonicalDigest('edit-batch', actor, batch.digestInput);
    return db.transaction((tx) => this.commit(tx, actor, { batch, digest }));
  }

  /** Replaces one document's body, conflicting only on that document's version. */
  async editDocument(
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
    return this.applyBatch(db, actor, {
      collectionId,
      operationId,
      changes: [{ kind: 'update', documentId, expectedVersionId, body }],
    });
  }

  /**
   * One locked edition write, shared by ordinary batches and managed publication. The
   * caller owns the transaction. A managed write never consults grants; its authority
   * is the exact managed root and scope, verified by the trusted caller.
   */
  async commit(
    tx: Tx,
    actor: Actor,
    { batch, digest, access = { kind: 'ordinary' } }: EditionWrite,
  ): Promise<EditResult> {
    const operation: WriteOperation = {
      collectionId: batch.collectionId,
      operationId: batch.operationId,
      actor,
      action:
        access.kind === 'managed' ? 'publish-managed-edition' : 'edit-batch',
      digest,
    };
    const admission = await this.admit(tx, operation, batch, access);
    if (admission.kind === 'answered') {
      return admission.result;
    }
    if (admission.kind === 'replayed') {
      return this.readCommitted(
        tx,
        operation.collectionId,
        admission.edition,
        true,
      );
    }
    return this.writeAdmitted(tx, operation, batch);
  }

  /** Compare the base and each expected version, then write what the batch changes. */
  private async writeAdmitted(
    tx: Tx,
    operation: WriteOperation,
    batch: PreparedBatch,
  ): Promise<EditResult> {
    const { collectionId } = operation;
    const head = (await this.editions.findHeadEdition(tx, collectionId)) ?? 0;
    if (batch.baseEdition !== undefined && batch.baseEdition !== head) {
      return { kind: 'conflict', reason: 'base-edition' };
    }
    const planned = await this.planChanges(tx, collectionId, batch.changes);
    if (planned.kind === 'conflict') {
      return planned;
    }
    const headTitle = await this.requireTitle(tx, collectionId, head);
    const title = batch.title ?? headTitle;
    if (isNoOpEdit(batch.changes.length, planned.plan, title !== headTitle)) {
      return this.recordNoOp(tx, operation);
    }
    const collision = findPathCollision(planned.open, planned.plan);
    if (collision !== undefined) {
      return { kind: 'path-conflict', collision };
    }
    return this.writeEdition(tx, operation, {
      edition: head + 1,
      title,
      plan: planned.plan,
    });
  }

  private async requireTitle(
    tx: Tx,
    collectionId: string,
    edition: number,
  ): Promise<string> {
    const title = await this.editions.findTitle(tx, collectionId, edition);
    if (title === undefined) {
      throw new Error('Head edition is missing');
    }
    return title;
  }

  /** Locks the collection and decides whether an edition write proceeds. */
  private async admit(
    tx: Tx,
    operation: WriteOperation,
    batch: PreparedBatch,
    access: EditAccess,
  ): Promise<Admission> {
    // 1. Serialize every writer of this collection; hide absence and non-membership alike.
    const member = await this.lockWriter(tx, operation, access);
    if (member === undefined) {
      return { kind: 'answered', result: NOT_AVAILABLE };
    }
    // 2. Replay by receipt: same digest returns the stored result.
    const replay = await this.findReplay(tx, operation);
    if (replay !== undefined) {
      return replay;
    }
    // 3. Fresh authorization.
    const refusal = refuseFreshWrite({ ...member, access }, batch);
    return refusal === undefined
      ? { kind: 'admitted' }
      : { kind: 'answered', result: refusal };
  }

  private async lockWriter(
    tx: Tx,
    { collectionId, actor }: WriteOperation,
    access: EditAccess,
  ): Promise<{ root: LockedRoot; role: GrantRole | undefined } | undefined> {
    const root = await this.locks.lockRoot(tx, collectionId);
    if (root === undefined) {
      return undefined;
    }
    if (access.kind === 'managed') {
      return isManagedRootOf(root, access.scopeId)
        ? { root, role: undefined }
        : undefined;
    }
    if (root.mode !== 'ordinary') {
      return undefined;
    }
    const role = await this.locks.readGrantRole(tx, collectionId, actor.userId);
    return role === undefined ? undefined : { root, role };
  }

  private async findReplay(
    tx: Tx,
    { collectionId, operationId, digest }: WriteOperation,
  ): Promise<Admission | undefined> {
    const receipt = await this.receipts.findReceipt(
      tx,
      collectionId,
      operationId,
    );
    if (receipt === undefined) {
      return undefined;
    }
    const replay = decideReplay(receipt, digest);
    return 'edition' in replay
      ? { kind: 'replayed', edition: replay.edition }
      : { kind: 'answered', result: replay.result };
  }

  /** Turns typed changes into intervals to close and open; refuses stale versions. */
  private async planChanges(
    tx: Tx,
    collectionId: string,
    changes: readonly PreparedChange[],
  ): Promise<ChangePlan> {
    const rows = await this.editions.listOpen(tx, collectionId);
    const open = new Map(rows.map((row) => [row.documentId, row]));
    const plan: EditPlan = { closes: [], opens: [], creates: [], bodies: [] };
    for (const change of changes) {
      const conflict = await this.planChange(
        tx,
        { collectionId, open, plan },
        change,
      );
      if (conflict !== undefined) {
        return conflict;
      }
    }
    return { kind: 'plan', plan, open };
  }

  private async planChange(
    tx: Tx,
    planning: {
      readonly collectionId: string;
      readonly open: ReadonlyMap<string, OpenVersion>;
      readonly plan: EditPlan;
    },
    change: PreparedChange,
  ): Promise<EditConflict | undefined> {
    const { collectionId, open, plan } = planning;
    if (change.kind === 'create') {
      planCreate(plan, change, randomUUID());
      return undefined;
    }
    const current = open.get(change.documentId);
    if (change.kind !== 'restore') {
      return planCurrent(plan, change, current);
    }
    if (current !== undefined) {
      return notRemovedConflict(change.documentId);
    }
    const source = await this.editions.findRetained(
      tx,
      collectionId,
      change.documentId,
      change.fromVersionId,
    );
    return planRestore(plan, change, source);
  }

  private async recordNoOp(
    tx: Tx,
    operation: WriteOperation,
  ): Promise<EditResult> {
    await this.receipts.insertReceipt(tx, {
      ...operation,
      resultKind: 'no-op',
    });
    return { kind: 'no-op', replayed: false };
  }

  /** Bodies, receipt, edition, the closed then the opened intervals, then search text. */
  private async writeEdition(
    tx: Tx,
    operation: WriteOperation,
    { edition, title, plan }: NewEdition,
  ): Promise<EditResult> {
    const { collectionId, operationId } = operation;
    const opens = await this.storeOpenedBodies(tx, collectionId, plan);
    await this.receipts.insertReceipt(tx, {
      ...operation,
      resultKind: 'edition-created',
      resultEdition: edition,
    });
    await this.editions.insertEdition(tx, {
      collectionId,
      edition,
      title,
      operationId,
    });
    await this.closeIntervals(tx, collectionId, edition, plan);
    if (plan.creates.length > 0) {
      await this.editions.insertDocuments(tx, collectionId, plan.creates);
    }
    await this.openIntervals(tx, collectionId, edition, opens);
    await this.indexOpenedAndClosed(tx, collectionId, plan, opens);
    return this.readCommitted(tx, collectionId, edition, false);
  }

  /** The result of an edition, read back identically for a fresh commit and a replay. */
  private async readCommitted(
    tx: Tx,
    collectionId: string,
    edition: number,
    replayed: boolean,
  ): Promise<EditResult> {
    const changed = await this.editions.listOpenedAt(tx, collectionId, edition);
    const ended = await this.editions.listEndedAt(tx, collectionId, edition);
    return toCommittedResult({ edition, replayed }, changed, ended);
  }

  /** Bodies are immutable and deduplicated; an edit's body may delta against its predecessor. */
  private async storeOpenedBodies(
    tx: Tx,
    collectionId: string,
    plan: EditPlan,
  ): Promise<NewVersion[]> {
    const ids = await this.texts.storeBodies(tx, collectionId, plan.bodies);
    return plan.opens.map((version) => {
      const bodyTextId = version.bodyTextId ?? ids.get(version.bodyDigest);
      return bodyTextId === undefined ? version : { ...version, bodyTextId };
    });
  }

  /** Closes each open interval once; any miss means the lock protocol was bypassed. */
  private async closeIntervals(
    tx: Tx,
    collectionId: string,
    edition: number,
    { closes }: EditPlan,
  ): Promise<void> {
    if (closes.length === 0) {
      return;
    }
    const closed = await this.editions.closeIntervals(
      tx,
      collectionId,
      edition,
      closes.map((version) => version.versionId),
    );
    if (closed !== closes.length) {
      throw new Error('Open interval was not closed exactly once');
    }
  }

  private async openIntervals(
    tx: Tx,
    collectionId: string,
    edition: number,
    opens: readonly NewVersion[],
  ): Promise<void> {
    if (opens.length === 0) {
      return;
    }
    await this.editions.insertVersions(
      tx,
      opens.map((version) => ({
        collectionId,
        documentId: version.documentId,
        fromEdition: edition,
        versionId: randomUUID(),
        path: version.path,
        title: version.title,
        mediaType: version.mediaType,
        labels: version.labels,
        bodyTextId: requireBodyTextId(version),
      })),
    );
  }

  /** Search text follows the open versions: index what opened, prune what closed. */
  private async indexOpenedAndClosed(
    tx: Tx,
    collectionId: string,
    plan: EditPlan,
    opens: readonly NewVersion[],
  ): Promise<void> {
    const texts = new Map(
      plan.bodies.map(({ body }) => [body.sha256, body.text]),
    );
    const opened = new Map<string, string | undefined>(
      opens.map((v) => [requireBodyTextId(v), texts.get(v.bodyDigest)]),
    );
    await this.texts.ensureIndexed(tx, collectionId, opened);
    await this.texts.pruneIndexed(tx, collectionId, [
      ...new Set(plan.closes.map((v) => v.bodyTextId)),
    ]);
  }
}
