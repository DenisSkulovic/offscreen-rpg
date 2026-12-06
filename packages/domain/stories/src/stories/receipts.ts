import { and, eq } from 'drizzle-orm';
import type { Actor, Tx } from '@offscreen/document-collections';
import { storyReceipt, type ReceiptAction } from '../db/tables.js';

export async function findReceipt(tx: Tx, actor: Actor, key: string) {
  const [row] = await tx
    .select({
      action: storyReceipt.action,
      digest: storyReceipt.digest,
      storyId: storyReceipt.storyId,
      resultConfigurationRevision: storyReceipt.resultConfigurationRevision,
    })
    .from(storyReceipt)
    .where(
      and(
        eq(storyReceipt.actorUserId, actor.userId),
        eq(storyReceipt.key, key),
      ),
    );
  return row;
}

/** True when written; false when another receipt owns (actor, key). */
export async function insertReceipt(
  tx: Tx,
  actor: Actor,
  key: string,
  action: ReceiptAction,
  digest: string,
  storyId: string,
  configurationRevision: number,
): Promise<boolean> {
  const rows = await tx
    .insert(storyReceipt)
    .values({
      actorUserId: actor.userId,
      key,
      action,
      digest,
      storyId,
      resultConfigurationRevision: configurationRevision,
    })
    .onConflictDoNothing()
    .returning({ key: storyReceipt.key });
  return rows.length === 1;
}
