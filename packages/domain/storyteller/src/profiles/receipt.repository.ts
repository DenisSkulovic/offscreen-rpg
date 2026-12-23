import { and, eq, sql } from 'drizzle-orm';
import type { Tx } from '@offscreen/db';
import { storytellerProfileReceipt } from '../db/tables/index.js';
import type { ReceiptKey, ReceiptRow } from './profile.types.js';

/** The stored results of idempotent profile mutations. */
export class ReceiptRepository {
  async find(tx: Tx, key: ReceiptKey): Promise<ReceiptRow | undefined> {
    const [row] = await tx
      .select()
      .from(storytellerProfileReceipt)
      .where(
        and(
          eq(storytellerProfileReceipt.actorId, key.actorId),
          eq(storytellerProfileReceipt.action, key.action),
          eq(storytellerProfileReceipt.requestKey, key.requestKey),
          key.profileId === null
            ? sql`${storytellerProfileReceipt.profileId} is null`
            : eq(storytellerProfileReceipt.profileId, key.profileId),
        ),
      );
    return row;
  }

  /** False when a concurrent writer already holds the key. */
  async insert(
    tx: Tx,
    key: ReceiptKey,
    digest: string,
    result: { profileId: string; revisionId: string | null },
  ): Promise<boolean> {
    const inserted = await tx
      .insert(storytellerProfileReceipt)
      .values({
        id: crypto.randomUUID(),
        ...key,
        requestDigest: digest,
        resultProfileId: result.profileId,
        resultRevisionId: result.revisionId,
      })
      .onConflictDoNothing()
      .returning({ id: storytellerProfileReceipt.id });
    return inserted.length === 1;
  }
}
