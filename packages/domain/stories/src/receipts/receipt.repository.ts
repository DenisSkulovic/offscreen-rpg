import { and, eq } from 'drizzle-orm';
import type { Actor } from '@offscreen/document-collections';
import type { Tx } from '@offscreen/db';
import { storyReceipt, type ReceiptAction } from '../db/stories.table.js';
import type { ReceiptIntent } from './identity.rules.js';

/** What one operation of an actor leaves on record. */
export interface NewReceipt {
  readonly key: string;
  readonly action: ReceiptAction;
  readonly request: ReceiptIntent;
  readonly storyId: string;
  readonly configurationRevision: number;
}

/** The idempotency receipts, one per actor, action and client key. */
export class ReceiptRepository {
  async find(tx: Tx, actor: Actor, action: ReceiptAction, key: string) {
    const [row] = await tx
      .select({
        intent: storyReceipt.intent,
        digest: storyReceipt.digest,
        storyId: storyReceipt.storyId,
        resultConfigurationRevision: storyReceipt.resultConfigurationRevision,
      })
      .from(storyReceipt)
      .where(
        and(
          eq(storyReceipt.actorUserId, actor.userId),
          eq(storyReceipt.action, action),
          eq(storyReceipt.key, key),
        ),
      );
    return row;
  }

  /** True when written; false when another receipt owns (actor, action, key). */
  async insert(tx: Tx, actor: Actor, receipt: NewReceipt): Promise<boolean> {
    const rows = await tx
      .insert(storyReceipt)
      .values({
        actorUserId: actor.userId,
        key: receipt.key,
        action: receipt.action,
        intent: receipt.request.intent,
        digest: receipt.request.digest,
        storyId: receipt.storyId,
        resultConfigurationRevision: receipt.configurationRevision,
      })
      .onConflictDoNothing()
      .returning({ key: storyReceipt.key });
    return rows.length === 1;
  }
}
