import { and, eq, isNull, lt, or, sql } from 'drizzle-orm';
import type { Executor } from '@offscreen/db';
import { billingEvent } from '../db/tables/billing.table.js';
import type { EventOutcome } from './event.types.js';

export type StoredEvent = typeof billingEvent.$inferSelect;

export interface EventReference {
  readonly id: string;
}

/** An attempt's error; `isFinal` also marks the event processed as failed. */
interface AttemptError {
  readonly code: string;
  readonly isFinal: boolean;
}

/** The verified Stripe events and how far each is processed (BIL-13, BIL-14). */
export class EventRepository {
  /** False when the event is already stored (BIL-80). */
  async insert(
    db: Executor,
    event: typeof billingEvent.$inferInsert,
  ): Promise<boolean> {
    const inserted = await db
      .insert(billingEvent)
      .values(event)
      .onConflictDoNothing()
      .returning({ id: billingEvent.stripeEventId });
    return inserted.length > 0;
  }

  /** A claim, so the webhook request and the sweep never process one event at once (BIL-14, BIL-85). */
  async claim(db: Executor, eventId: string): Promise<StoredEvent | undefined> {
    const [claimed] = await db
      .update(billingEvent)
      .set({
        claimedAt: sql`now()`,
        lastAttemptAt: sql`now()`,
        attempts: sql`${billingEvent.attempts} + 1`,
      })
      .where(
        and(
          eq(billingEvent.stripeEventId, eventId),
          isNull(billingEvent.processedAt),
          or(
            isNull(billingEvent.claimedAt),
            lt(billingEvent.claimedAt, sql`now() - interval '1 minute'`),
          ),
        ),
      )
      .returning();
    return claimed;
  }

  async finish(
    db: Executor,
    eventId: string,
    outcome: EventOutcome,
  ): Promise<void> {
    await db
      .update(billingEvent)
      .set({ processedAt: sql`now()`, outcome, claimedAt: null })
      .where(eq(billingEvent.stripeEventId, eventId));
  }

  /** Releases the claim and records the error's code (BIL-86 to BIL-88). */
  async releaseWithError(
    db: Executor,
    eventId: string,
    { code, isFinal }: AttemptError,
  ): Promise<void> {
    await db
      .update(billingEvent)
      .set({
        lastError: code,
        claimedAt: null,
        ...(isFinal && { processedAt: sql`now()`, outcome: 'failed' }),
      })
      .where(eq(billingEvent.stripeEventId, eventId));
  }

  /** Those stored at least a minute ago, least recently attempted first (BIL-114, BIL-154). */
  async listUnprocessed(
    db: Executor,
    limit: number,
  ): Promise<readonly EventReference[]> {
    return await db
      .select({ id: billingEvent.stripeEventId })
      .from(billingEvent)
      .where(
        and(
          isNull(billingEvent.processedAt),
          lt(billingEvent.receivedAt, sql`now() - interval '1 minute'`),
        ),
      )
      .orderBy(sql`${billingEvent.lastAttemptAt} ASC NULLS FIRST`)
      .limit(limit);
  }
}
