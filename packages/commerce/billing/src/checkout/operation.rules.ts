import type { OperationRequest } from '../db/tables/billing.table.js';
import {
  errorCode,
  isAmbiguous,
  isSavedServerError,
  SAVED_SERVER_ERROR,
} from '../stripe/stripe-error.rules.js';
import type { Failure } from '../stripe/stripe-error.rules.js';
import type { Kind } from './checkout.types.js';

export interface NewOperation {
  readonly id: string;
  readonly userId: string;
  readonly kind: Kind;
  readonly createdAt: Date;
  readonly request: OperationRequest;
}

export interface PendingOperation extends NewOperation {
  readonly state: 'pending';
  readonly idempotencyKey: string;
  readonly updatedAt: Date;
}

/** What a failed call does to its operation, and the answer to the account. */
export interface OperationFailure {
  readonly state: 'pending' | 'failed' | 'abandoned';
  readonly errorCode: string | null;
  readonly result: Failure;
}

/**
 * A new operation's row. Its idempotency key is derived from its id, so it is fixed the
 * moment the row commits (BIL-45, BIL-55, BIL-129).
 */
export function pendingOperation(input: NewOperation): PendingOperation {
  return {
    ...input,
    state: 'pending',
    idempotencyKey: `storyhand-billing-${input.id}`,
    updatedAt: input.createdAt,
  };
}

/**
 * An operation whose outcome is unknown stays pending for a replay with the same key (BIL-8),
 * except a checkout whose server error Stripe saved under that key (BIL-62). Anything else is
 * Stripe's final refusal (BIL-66).
 */
export function operationFailure(kind: Kind, error: unknown): OperationFailure {
  const saved = isSavedServerError(error);
  const result = { kind: 'retry_later' } as const;
  if (saved && kind === 'checkout') {
    // Replaying the key would return the same error; the session, if any, was never handed out.
    return { state: 'abandoned', errorCode: null, result };
  }
  if (isAmbiguous(error)) {
    return {
      state: 'pending',
      errorCode: saved ? SAVED_SERVER_ERROR : null,
      result,
    };
  }
  const code = errorCode(error);
  return {
    state: 'failed',
    errorCode: code,
    result: { kind: 'failed', code },
  };
}
