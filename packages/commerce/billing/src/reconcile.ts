import { and, asc, eq, isNull, lt, sql } from 'drizzle-orm';
import { resolveSession, settleCheckout } from './checkout.js';
import { customerOf, resumeCustomer } from './customers.js';
import type { BillingDeps } from './deps.js';
import {
  billingCustomer,
  billingEvent,
  billingOperation,
} from './db/tables.js';
import { processEvent } from './events.js';
import { findInFlight } from './operations.js';
import { syncCustomer } from './projection.js';
import { readBilling } from './reads.js';
import type { BillingView } from './schemas.js';

/*
 * Recovery of lost responses and missed events (BIL-23 to BIL-25), always from Stripe's
 * objects. A browser returning from Checkout only triggers the read; it proves nothing.
 */

const REFRESH_QUIET_MS = 10_000;

export async function refreshAccount(
  deps: BillingDeps,
  userId: string,
): Promise<BillingView> {
  const customer = await customerOf(deps.db, userId);
  if (!customer) {
    return readBilling(deps, userId);
  }
  const [mapping] = await deps.db
    .select({ syncedAt: billingCustomer.syncedAt })
    .from(billingCustomer)
    .where(eq(billingCustomer.userId, userId));
  if (
    mapping?.syncedAt &&
    Date.now() - mapping.syncedAt.getTime() < REFRESH_QUIET_MS
  ) {
    return readBilling(deps, userId);
  }
  try {
    await syncCustomer(deps, customer);
    const [checkout] = await findInFlight(deps.db, userId, 'checkout');
    if (checkout) {
      await settleCheckout(deps, checkout);
    }
  } catch {
    // Best effort: the projection stays as it was, and the sweep tries again.
  }
  return readBilling(deps, userId);
}

interface ReconcileCounts {
  readonly operations: number;
  readonly events: number;
  readonly checkouts: number;
  readonly customers: number;
}

/** One bounded sweep: each phase takes at most `limit` rows, oldest first (BIL-24). */
export async function reconcileBilling(
  deps: BillingDeps,
  options: { readonly limit?: number } = {},
): Promise<ReconcileCounts> {
  const limit = options.limit ?? 25;
  if (!Number.isInteger(limit) || limit < 1 || limit > 500) {
    throw new RangeError('limit must be a whole number from 1 to 500');
  }
  const { db } = deps;

  const pending = await db
    .select()
    .from(billingOperation)
    .where(eq(billingOperation.state, 'pending'))
    .orderBy(asc(billingOperation.updatedAt))
    .limit(limit);
  const operations = await each(pending, (operation) =>
    operation.kind === 'customer'
      ? resumeCustomer(deps, operation)
      : settleCheckout(deps, operation),
  );

  const unprocessed = await db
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
  const events = await each(unprocessed, ({ id }) => processEvent(deps, id));

  const expired = await db
    .select()
    .from(billingOperation)
    .where(
      and(
        eq(billingOperation.kind, 'checkout'),
        eq(billingOperation.state, 'open'),
        lt(billingOperation.expiresAt, sql`now()`),
      ),
    )
    .limit(limit);
  const checkouts = await each(expired, (operation) =>
    resolveSession(deps, operation),
  );

  const stale = await db
    .select({ id: billingCustomer.stripeCustomerId })
    .from(billingCustomer)
    .orderBy(sql`${billingCustomer.syncedAt} asc nulls first`)
    .limit(limit);
  const customers = await each(stale, ({ id }) => syncCustomer(deps, id));

  return { operations, events, checkouts, customers };
}

/** Works through the items in turn; one item's failure never stops the sweep, the next sweep retries it. */
async function each<T>(
  items: readonly T[],
  work: (item: T) => Promise<unknown>,
): Promise<number> {
  for (const item of items) {
    try {
      await work(item);
    } catch {
      // Left for the next sweep.
    }
  }
  return items.length;
}
