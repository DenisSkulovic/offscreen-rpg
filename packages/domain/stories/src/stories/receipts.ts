import { and, eq } from 'drizzle-orm';
import type { Actor } from '@offscreen/document-collections';
import type { Tx } from '@offscreen/db';
import { storyReceipt, type ReceiptAction } from '../db/tables.js';

export interface ReceiptIntent {
  readonly intent: string;
  readonly digest: string;
}

export async function findReceipt(
  tx: Tx,
  actor: Actor,
  action: ReceiptAction,
  key: string,
) {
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

/** Same operation: the digest is a fast path, exact intent equality decides. */
export const sameIntent = (
  receipt: { intent: string; digest: string },
  request: ReceiptIntent,
): boolean =>
  receipt.digest === request.digest && receipt.intent === request.intent;

/** True when written; false when another receipt owns (actor, action, key). */
export async function insertReceipt(
  tx: Tx,
  actor: Actor,
  key: string,
  action: ReceiptAction,
  request: ReceiptIntent,
  storyId: string,
  configurationRevision: number,
): Promise<boolean> {
  const rows = await tx
    .insert(storyReceipt)
    .values({
      actorUserId: actor.userId,
      key,
      action,
      intent: request.intent,
      digest: request.digest,
      storyId,
      resultConfigurationRevision: configurationRevision,
    })
    .onConflictDoNothing()
    .returning({ key: storyReceipt.key });
  return rows.length === 1;
}
