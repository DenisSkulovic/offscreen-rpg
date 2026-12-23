import { randomUUID } from 'node:crypto';
import type { Tx } from '@offscreen/db';
import type { SearchIndexService } from '../indexing/search-index.service.js';
import type { OperationReceiptRepository } from '../operations/operation-receipt.repository.js';
import type { BodyStoreService } from './body-store.service.js';
import { requireBodyTextId, toCommittedResult } from './edit-plan.rules.js';
import type {
  EditPlan,
  EditResult,
  NewVersion,
  WriteOperation,
} from './edit.types.js';
import type { EditionWriteRepository } from './edition-write.repository.js';

export interface NewEdition {
  readonly edition: number;
  readonly title: string;
  readonly plan: EditPlan;
}

/** Records the outcome of an admitted edit: its receipt, and the edition it creates. */
export class EditionWriterService {
  constructor(
    private readonly receipts: OperationReceiptRepository,
    private readonly editions: EditionWriteRepository,
    private readonly bodies: BodyStoreService,
    private readonly index: SearchIndexService,
  ) {}

  async recordNoOp(tx: Tx, operation: WriteOperation): Promise<EditResult> {
    await this.receipts.insertReceipt(tx, {
      ...operation,
      resultKind: 'no-op',
    });
    return { kind: 'no-op', replayed: false };
  }

  /** Bodies, receipt, edition, the closed then the opened intervals, then search text. */
  async writeEdition(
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
  async readCommitted(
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
    const ids = await this.bodies.storeBodies(tx, collectionId, plan.bodies);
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
    await this.index.ensureIndexed(tx, collectionId, opened);
    await this.index.pruneIndexed(tx, collectionId, [
      ...new Set(plan.closes.map((v) => v.bodyTextId)),
    ]);
  }
}
