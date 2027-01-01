import { randomUUID } from 'node:crypto';
import { createTestDatabase } from '@offscreen/db/test-database';
import type { TestDatabase } from '@offscreen/db/test-database';
import { findMembershipOffer } from '@offscreen/pricing';
import { asc, eq, sql } from 'drizzle-orm';
import type { SQL } from 'drizzle-orm';
import type Stripe from 'stripe';
import { onTestFinished } from 'vitest';
import {
  createBillingParts,
  createMembershipEnding,
} from '../../src/billing.module.js';
import type { CheckoutResult } from '../../src/checkout/checkout.types.js';
import {
  billingCustomer,
  billingEvent,
  billingMembershipEnding,
  billingOperation,
} from '../../src/db/tables/index.js';
import { PRICE, RETURN_URL, SECRET } from './facts.js';
import { FakeStripe } from './fake-stripe.js';
import { must } from './must.js';

export type World = Awaited<ReturnType<typeof openWorld>>;

/** What the database's own clock decides, as it would be some time later. */
interface EventAge {
  readonly receivedAt?: SQL;
  readonly claimedAt?: SQL;
  readonly lastAttemptAt?: SQL;
  readonly attempts?: number;
}

/** The moment `interval` before the database's now, such as `ago('2 minutes')`. */
export function ago(interval: string): SQL {
  return sql`now() - ${interval}::interval`;
}

export function sessionId(url: string): string {
  return must(url.split('/').pop());
}

export function newUser(): string {
  return `user_${randomUUID().replaceAll('-', '')}`;
}

/**
 * Billing over a database of its own and a Stripe of its own, until the case ends. Each case
 * opens one, because a sweep takes what is due for every account.
 */
export async function openWorld(
  connect: (fake: FakeStripe) => Promise<Stripe> | Stripe = (fake) =>
    fake.client(),
) {
  const database = await createTestDatabase();
  onTestFinished(database.close);
  const fake = new FakeStripe();
  const offer = must(
    findMembershipOffer({ STRIPE_MEMBERSHIP_PRICE_ID: PRICE }),
  );
  const parts = createBillingParts({
    db: database.db,
    stripe: await connect(fake),
    config: { secretKey: 'sk_test_fake', webhookSecret: SECRET, offer },
    logger: undefined,
  });
  const calls = callBilling(parts, fake);
  return {
    database,
    fake,
    ...parts,
    ...calls,
    ...readRows(database),
    ...ageRows(database),
    ...orderRows(database),
    race: async <T>(holding: SQL, call: () => Promise<T>) =>
      await race(database, holding, call),
  };
}

function callBilling(
  parts: ReturnType<typeof createBillingParts>,
  fake: FakeStripe,
) {
  async function startCheckout(userId: string): Promise<CheckoutResult> {
    return await parts.checkout.startCheckout({
      userId,
      returnUrl: RETURN_URL,
    });
  }

  /** The URL of a checkout that must start. */
  async function redirect(userId: string): Promise<string> {
    const result = await startCheckout(userId);
    if (result.kind !== 'redirect') {
      throw new Error(`the checkout did not start: ${result.kind}`);
    }
    return result.url;
  }

  /** The id of a verified event that is stored and not yet processed. */
  async function store(
    type: string,
    object: Record<string, unknown>,
  ): Promise<string> {
    const { id, body, signature } = fake.event(type, object, SECRET);
    const received = await parts.stripeEvents.receiveEvent(body, signature);
    if (received.kind !== 'accepted') {
      throw new Error(`the event was not stored: ${received.code}`);
    }
    return id;
  }

  async function deliver(type: string, object: Record<string, unknown>) {
    return await parts.stripeEvents.processEvent(await store(type, object));
  }

  /** An account that completed Checkout in Stripe; no event is delivered yet. */
  async function subscribe(status = 'active') {
    const userId = newUser();
    const url = await redirect(userId);
    const subscription = fake.completeCheckout(sessionId(url), {
      priceId: PRICE,
      status,
    });
    return {
      userId,
      subscription,
      session: must(fake.sessions.get(sessionId(url))),
      invoice: must(fake.invoices.get(must(subscription.latest_invoice))),
    };
  }

  return { startCheckout, redirect, store, deliver, subscribe };
}

function readRows({ owner }: TestDatabase) {
  return {
    /** The account's operations, by state. */
    listOperations: async (userId: string) =>
      await owner
        .select()
        .from(billingOperation)
        .where(eq(billingOperation.userId, userId))
        .orderBy(asc(billingOperation.state)),
    listMappings: async () =>
      await owner
        .select({
          userId: billingCustomer.userId,
          customerId: billingCustomer.stripeCustomerId,
        })
        .from(billingCustomer),
    readEvent: async (eventId: string) => {
      const [event] = await owner
        .select()
        .from(billingEvent)
        .where(eq(billingEvent.stripeEventId, eventId));
      return must(event);
    },
    /** The ids of the events that are processed. */
    listProcessed: async () =>
      (await owner.select().from(billingEvent))
        .filter(({ processedAt }) => processedAt !== null)
        .map(({ stripeEventId }) => stripeEventId),
  };
}

/** Time passes for one row: what the database's own clock decides cannot be moved otherwise. */
function ageRows({ owner }: TestDatabase) {
  return {
    ageEvent: async (eventId: string, age: EventAge) => {
      await owner
        .update(billingEvent)
        .set(age)
        .where(eq(billingEvent.stripeEventId, eventId));
    },
    ageOperations: async (
      userId: string,
      age: {
        readonly createdAt?: SQL;
        readonly updatedAt?: SQL;
        readonly sessionReadAt?: SQL;
        readonly expiresAt?: SQL;
      },
    ) => {
      await owner
        .update(billingOperation)
        .set(age)
        .where(eq(billingOperation.userId, userId));
    },
    /** A Customer that an earlier payment linked. */
    link: async (userId: string, stripeCustomerId: string) => {
      await owner.insert(billingCustomer).values({ userId, stripeCustomerId });
    },
    ageCustomer: async (userId: string, syncedAt: SQL | null) => {
      await owner
        .update(billingCustomer)
        .set({ syncedAt })
        .where(eq(billingCustomer.userId, userId));
    },
  };
}

/** The orders to end a membership, as a caller stores them and as they age. */
function orderRows({ db, owner }: TestDatabase) {
  return {
    /** An order as a caller stores it: in a transaction of its own. */
    order: async (userId: string) => {
      await db.transaction(async (tx) => {
        await createMembershipEnding().endMembership(tx, userId);
      });
    },
    listOrders: async (userId: string) =>
      await owner
        .select()
        .from(billingMembershipEnding)
        .where(eq(billingMembershipEnding.userId, userId)),
    ageOrders: async (userId: string, age: string) => {
      await owner
        .update(billingMembershipEnding)
        .set({ orderedAt: ago(age) })
        .where(eq(billingMembershipEnding.userId, userId));
    },
  };
}

/** Two calls that both reach the lock `holding` keeps them from, before either goes on. */
async function race<T>(
  database: TestDatabase,
  holding: SQL,
  call: () => Promise<T>,
): Promise<readonly T[]> {
  const { calls } = await database.owner.transaction(async (tx) => {
    await tx.execute(holding);
    const racing = Promise.all([call(), call()]);
    racing.catch(() => undefined);
    await database.waitUntilBlocked(2);
    return { calls: racing };
  });
  return await calls;
}
