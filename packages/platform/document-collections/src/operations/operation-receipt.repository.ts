import { and, eq } from 'drizzle-orm';
import type { Tx } from '@offscreen/db';
import { collectionOperation } from '../db/tables.js';
import type { NewReceipt, Receipt } from './operation.types.js';

/** The receipts that make a collection's operations replayable. */
export class OperationReceiptRepository {
  async findReceipt(
    tx: Tx,
    collectionId: string,
    operationId: string,
  ): Promise<Receipt | undefined> {
    const [row] = await tx
      .select({
        digest: collectionOperation.digest,
        resultKind: collectionOperation.resultKind,
        resultEdition: collectionOperation.resultEdition,
      })
      .from(collectionOperation)
      .where(
        and(
          eq(collectionOperation.collectionId, collectionId),
          eq(collectionOperation.operationId, operationId),
        ),
      );
    return row === undefined
      ? undefined
      : {
          digest: row.digest,
          resultKind: row.resultKind,
          resultEdition: row.resultEdition,
        };
  }

  async insertReceipt(tx: Tx, receipt: NewReceipt): Promise<void> {
    await tx.insert(collectionOperation).values({
      collectionId: receipt.collectionId,
      operationId: receipt.operationId,
      actorUserId: receipt.actor.userId,
      action: receipt.action,
      digest: receipt.digest,
      resultKind: receipt.resultKind,
      resultEdition: receipt.resultEdition ?? null,
    });
  }
}
