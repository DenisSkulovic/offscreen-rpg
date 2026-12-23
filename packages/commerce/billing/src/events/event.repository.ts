import { and, eq, isNull, lt, or, sql } from 'drizzle-orm';
import type { Db } from '@offscreen/db';
import { billingEvent } from '../db/tables/billing.table.js';
import type { EventOutcome } from './event.types.js';

export class EventRepository {
  constructor(private readonly db: Db) {}

  /** False when the event is already stored. */
  async insert(event: typeof billingEvent.$inferInsert): Promise<boolean> {
    const inserted = await this.db
      .insert(billingEvent)
      .values(event)
      .onConflictDoNothing()
      .returning({ id: billingEvent.stripeEventId });
    return inserted.length > 0;
  }

  /** A claim, so the webhook request and the sweep never process one event at once. */
  async claim(eventId: string) {
    const [claimed] = await this.db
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
    return claimed ?? null;
  }

  async finish(eventId: string, outcome: EventOutcome): Promise<void> {
    await this.db
      .update(billingEvent)
      .set({ processedAt: sql`now()`, outcome, claimedAt: null })
      .where(eq(billingEvent.stripeEventId, eventId));
  }

  /** Releases the claim with the error; `final` also marks the event processed as failed. */
  async releaseWithError(
    eventId: string,
    error: { readonly code: string; readonly final: boolean },
  ): Promise<void> {
    await this.db
      .update(billingEvent)
      .set({
        lastError: error.code,
        claimedAt: null,
        ...(error.final && { processedAt: sql`now()`, outcome: 'failed' }),
      })
      .where(eq(billingEvent.stripeEventId, eventId));
  }

  listUnprocessed(limit: number) {
    return this.db
      .select({ id: billingEvent.stripeEventId })
      .from(billingEvent)
      .where(
        and(
          isNull(billingEvent.processedAt),
          lt(billingEvent.receivedAt, sql`now() - interval '1 minute'`),
        ),
      )
      .orderBy(sql`${billingEvent.lastAttemptAt} asc nulls first`)
      .limit(limit);
  }
}
