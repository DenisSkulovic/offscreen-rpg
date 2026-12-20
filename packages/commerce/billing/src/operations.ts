import { randomUUID } from 'node:crypto';
import { and, eq, inArray, sql } from 'drizzle-orm';
import type { Db, Executor } from '@offscreen/db';
import { billingOperation, type OperationRequest } from './db/tables.js';

/*
 * Persisted operations around ambiguous Stripe mutations (BIL-4, BIL-7, BIL-8, BIL-32). The
 * key is derived from the operation id, so it is fixed the moment the row commits.
 */

export type Operation = typeof billingOperation.$inferSelect;
export type Kind = Operation['kind'];

/** Stripe keeps idempotency keys for at least 24 hours; replay a Customer create within 23. */
const CUSTOMER_REPLAY_MS = 23 * 60 * 60 * 1000;
/** A Checkout replay must keep `expires_at` ≥ 30 minutes ahead of an expiry set at +60. */
const CHECKOUT_REPLAY_MS = 25 * 60 * 1000;

export type Failure =
  | { readonly status: 'retry_later' }
  | { readonly status: 'failed'; readonly code: string };

/**
 * Insert the kind's in-flight operation unless one exists, and return the one in flight; or
 * null when `settled` says, under the account's lock, that no operation is needed any more.
 * The lock closes the race where a caller that read "nothing yet" starts a second operation
 * with a new key just after another one succeeded.
 */
export async function inFlight(
  db: Db,
  input: {
    readonly userId: string;
    readonly kind: Kind;
    readonly request: (id: string, createdAt: Date) => OperationRequest;
    readonly settled: (tx: Executor) => Promise<boolean>;
  },
): Promise<Operation | null> {
  const { userId, kind, request, settled } = input;
  return db.transaction(async (tx) => {
    await tx.execute(
      sql`select pg_advisory_xact_lock(hashtextextended(${`billing:${userId}`}, 0))`,
    );
    const [existing] = await findInFlight(tx, userId, kind);
    if (existing) {
      return existing;
    }
    if (await settled(tx)) {
      return null;
    }
    const id = randomUUID();
    const createdAt = new Date(Math.floor(Date.now() / 1000) * 1000);
    const [created] = await tx
      .insert(billingOperation)
      .values({
        id,
        userId,
        kind,
        state: 'pending',
        idempotencyKey: `storyhand-billing-${id}`,
        request: request(id, createdAt),
        createdAt,
        updatedAt: createdAt,
      })
      .returning();
    return created ?? null;
  });
}

export function findInFlight(db: Executor, userId: string, kind: Kind) {
  return db
    .select()
    .from(billingOperation)
    .where(
      and(
        eq(billingOperation.userId, userId),
        eq(billingOperation.kind, kind),
        inArray(billingOperation.state, ['pending', 'open']),
      ),
    );
}

export async function setState(
  db: Executor,
  id: string,
  state: Operation['state'],
  fields: Partial<
    Pick<Operation, 'stripeObjectId' | 'url' | 'expiresAt' | 'errorCode'>
  > = {},
): Promise<void> {
  // Only an operation still in flight moves; a settled one keeps its outcome.
  await db
    .update(billingOperation)
    .set({ state, ...fields, updatedAt: sql`now()` })
    .where(
      and(
        eq(billingOperation.id, id),
        inArray(billingOperation.state, ['pending', 'open']),
      ),
    );
}

export function isReplayable(operation: Operation, now = Date.now()): boolean {
  const window =
    operation.kind === 'customer' ? CUSTOMER_REPLAY_MS : CHECKOUT_REPLAY_MS;
  return now - operation.createdAt.getTime() < window;
}

/**
 * Unknown outcome (no answer, 5xx, 429, 409 in-progress): keep pending for a replay with the
 * same key. Anything else is Stripe's deterministic refusal: the operation failed (BIL-8).
 */
export async function recordFailure(
  db: Db,
  operation: Operation,
  error: unknown,
): Promise<Failure> {
  if (isAmbiguous(error)) {
    await db
      .update(billingOperation)
      .set({
        errorCode: isSavedServerError(error) ? SAVED_SERVER_ERROR : null,
        updatedAt: sql`now()`,
      })
      .where(eq(billingOperation.id, operation.id));
    return { status: 'retry_later' };
  }
  const code = errorCode(error);
  await setState(db, operation.id, 'failed', { errorCode: code });
  return { status: 'failed', code };
}

/** What Billing reads of a Stripe SDK error, from either SDK build (CJS or ESM). */
interface StripeFailure {
  readonly type: string;
  readonly rawType?: string | undefined;
  readonly code?: string | undefined;
  readonly statusCode?: number | undefined;
}

/** A Stripe SDK error, recognized by its `type` (the SDK's class name), not by class identity. */
export function stripeFailure(error: unknown): StripeFailure | null {
  if (
    error instanceof Error &&
    'type' in error &&
    typeof error.type === 'string' &&
    error.type.startsWith('Stripe')
  ) {
    const field = (name: string): unknown => Reflect.get(error, name);
    const rawType = field('rawType');
    const code = field('code');
    const statusCode = field('statusCode');
    return {
      type: error.type,
      rawType: typeof rawType === 'string' ? rawType : undefined,
      code: typeof code === 'string' ? code : undefined,
      statusCode: typeof statusCode === 'number' ? statusCode : undefined,
    };
  }
  return null;
}

/**
 * A server error Stripe answered, rather than a lost connection. Stripe saves it under the
 * idempotency key and replays it unchanged, so replaying the key cannot help (BIL-4, BIL-8).
 */
export const SAVED_SERVER_ERROR = 'api_error';

export function isSavedServerError(error: unknown): boolean {
  // Typed by Stripe itself; a 502 or 503 from a proxy on the way carries no Stripe type.
  return stripeFailure(error)?.rawType === SAVED_SERVER_ERROR;
}

export function isAmbiguous(error: unknown): boolean {
  const failure = stripeFailure(error);
  if (!failure) {
    return true;
  }
  const status = failure.statusCode;
  return (
    status === undefined || status >= 500 || status === 429 || status === 409
  );
}

/** Stripe's error code, or the error's name; never its message (BIL-14). */
export function errorCode(error: unknown): string {
  const failure = stripeFailure(error);
  if (failure) {
    return failure.code ?? failure.rawType ?? failure.type;
  }
  return error instanceof Error ? error.name : 'unknown_error';
}

export function isMissing(error: unknown): boolean {
  return stripeFailure(error)?.code === 'resource_missing';
}
