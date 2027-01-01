import {
  and,
  asc,
  eq,
  inArray,
  isNull,
  lte,
  notExists,
  notInArray,
  sql,
} from 'drizzle-orm';
import type { Executor } from '@offscreen/db';
import { PAGE_WAIT_MS } from '../checkout/checkout.rules.js';
import {
  billingMembershipEnding,
  billingOperation,
  billingSubscription,
} from '../db/tables/index.js';
import { ENDED_STATUSES } from '../subscriptions/projection.types.js';

/** An unfinished order to end an account's membership. */
export interface DueOrder {
  readonly id: string;
  readonly userId: string;
}

export interface UnfinishedCount {
  readonly unfinished: number;
  /** Of them, those stored more than an hour ago (BIL-229). */
  readonly overdue: number;
}

/** The orders to end a membership, as a sweep carries them out. */
export class EndingRepository {
  /** Those never attempted first, then the least recently attempted (BIL-224). */
  async listDue(db: Executor, limit: number): Promise<readonly DueOrder[]> {
    return await db
      .select({
        id: billingMembershipEnding.id,
        userId: billingMembershipEnding.userId,
      })
      .from(billingMembershipEnding)
      .where(isNull(billingMembershipEnding.finishedAt))
      .orderBy(
        sql`${billingMembershipEnding.attemptedAt} ASC NULLS FIRST`,
        asc(billingMembershipEnding.orderedAt),
      )
      .limit(limit);
  }

  /** Whether the order is still unfinished; a finished one is left as it is (BIL-238). */
  async markAttempted(db: Executor, id: string): Promise<boolean> {
    const marked = await db
      .update(billingMembershipEnding)
      .set({ attemptedAt: sql`now()` })
      .where(
        and(
          eq(billingMembershipEnding.id, id),
          isNull(billingMembershipEnding.finishedAt),
        ),
      )
      .returning({ id: billingMembershipEnding.id });
    return marked.length > 0;
  }

  /**
   * Finishes the order, unless it is younger than the longest call that hands out a page (BIL-213),
   * a checkout of the account is in flight (BIL-222) or our records show a subscription of it that
   * has not ended (BIL-234). No checkout begins while it is unfinished.
   */
  async finish(db: Executor, id: string): Promise<void> {
    const inFlight = db
      .select({ id: billingOperation.id })
      .from(billingOperation)
      .where(
        and(
          eq(billingOperation.userId, billingMembershipEnding.userId),
          eq(billingOperation.kind, 'checkout'),
          inArray(billingOperation.state, ['pending', 'open']),
        ),
      );
    const unended = db
      .select({ id: billingSubscription.stripeSubscriptionId })
      .from(billingSubscription)
      .where(
        and(
          eq(billingSubscription.userId, billingMembershipEnding.userId),
          notInArray(billingSubscription.status, [...ENDED_STATUSES]),
        ),
      );
    await db
      .update(billingMembershipEnding)
      .set({ finishedAt: sql`now()` })
      .where(
        and(
          eq(billingMembershipEnding.id, id),
          lte(
            billingMembershipEnding.orderedAt,
            sql`now() - make_interval(secs => ${PAGE_WAIT_MS / 1000})`,
          ),
          notExists(inFlight),
          notExists(unended),
        ),
      );
  }

  async countUnfinished(db: Executor): Promise<UnfinishedCount> {
    const { rows } = await db.execute<{
      readonly unfinished: number;
      readonly overdue: number;
    }>(sql`
      SELECT
        count(*)::integer AS unfinished,
        (
          count(*) FILTER (
            WHERE
              ordered_at < now() - INTERVAL '1 hour'
          )
        )::integer AS overdue
      FROM
        billing_membership_ending
      WHERE
        finished_at IS NULL
    `);
    const [row] = rows;
    if (row === undefined) {
      throw new Error('the unfinished orders were not counted');
    }
    return row;
  }
}
