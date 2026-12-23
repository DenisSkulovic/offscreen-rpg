import type { OperationRequest } from '../db/tables/billing.table.js';
import {
  errorCode,
  isAmbiguous,
  isSavedServerError,
  SAVED_SERVER_ERROR,
  type Failure,
} from '../stripe/stripe-error.rules.js';
import type { Kind } from './checkout.types.js';

/**
 * A new operation's row. Its idempotency key is derived from its id, so it is fixed the
 * moment the row commits (BIL-4, BIL-7, BIL-32).
 */
export function pendingOperation(input: {
  readonly id: string;
  readonly userId: string;
  readonly kind: Kind;
  readonly createdAt: Date;
  readonly request: OperationRequest;
}) {
  return {
    ...input,
    state: 'pending' as const,
    idempotencyKey: `storyhand-billing-${input.id}`,
    updatedAt: input.createdAt,
  };
}

/**
 * What a failed call does to its operation (BIL-4, BIL-8). Unknown outcome (no answer, 5xx,
 * 429, 409 in-progress): it stays pending for a replay with the same key, except a checkout
 * whose server error Stripe saved under that key. Anything else is Stripe's deterministic
 * refusal: the operation failed. A null state leaves it pending.
 */
export function operationFailure(
  kind: Kind,
  error: unknown,
): {
  readonly state: 'failed' | 'abandoned' | null;
  readonly errorCode: string | null;
  readonly result: Failure;
} {
  const saved = isSavedServerError(error);
  const result = { status: 'retry_later' } as const;
  if (saved && kind === 'checkout') {
    // Replaying the key would return the same error; the session, if any, was never handed out.
    return { state: 'abandoned', errorCode: null, result };
  }
  if (isAmbiguous(error)) {
    return {
      state: null,
      errorCode: saved ? SAVED_SERVER_ERROR : null,
      result,
    };
  }
  const code = errorCode(error);
  return {
    state: 'failed',
    errorCode: code,
    result: { status: 'failed', code },
  };
}
