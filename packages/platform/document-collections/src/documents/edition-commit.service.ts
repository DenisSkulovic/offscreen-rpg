import type { Tx } from '@offscreen/db';
import type { Actor } from '../operations/operation.types.js';
import type { ChangePlanService } from './change-plan.service.js';
import { findPathCollision, isNoOpEdit } from './edit-plan.rules.js';
import type { EditionWrite, EditResult, WriteOperation } from './edit.types.js';
import type { EditionWriteRepository } from './edition-write.repository.js';
import type { EditionWriterService } from './edition-writer.service.js';
import type { PreparedBatch } from './changes.types.js';
import type { WriteAdmissionService } from './write-admission.service.js';

/**
 * One locked edition write, shared by ordinary batches and managed publication. The
 * caller owns the transaction. A managed write never consults grants; its authority
 * is the exact managed root and scope, verified by the trusted caller.
 */
export class EditionCommitService {
  constructor(
    private readonly admissions: WriteAdmissionService,
    private readonly plans: ChangePlanService,
    private readonly writer: EditionWriterService,
    private readonly editions: EditionWriteRepository,
  ) {}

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
    const admission = await this.admissions.admit(tx, operation, batch, access);
    if (admission.kind === 'answered') {
      return admission.result;
    }
    if (admission.kind === 'replayed') {
      return this.writer.readCommitted(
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
    const planned = await this.plans.planChanges(
      tx,
      collectionId,
      batch.changes,
    );
    if (planned.kind === 'conflict') {
      return planned;
    }
    const headTitle = await this.requireTitle(tx, collectionId, head);
    const title = batch.title ?? headTitle;
    if (isNoOpEdit(batch.changes.length, planned.plan, title !== headTitle)) {
      return this.writer.recordNoOp(tx, operation);
    }
    const collision = findPathCollision(planned.open, planned.plan);
    if (collision !== undefined) {
      return { kind: 'path-conflict', collision };
    }
    return this.writer.writeEdition(tx, operation, {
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
}
