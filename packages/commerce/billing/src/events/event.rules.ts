import { errorCode, isMissing } from '../stripe/stripe-error.rules.js';

/** An event is attempted at most this many times before it is left for an operator. */
export const MAX_ATTEMPTS = 10;

/** The id of the object an event is about, when its payload names one (BIL-13). */
export function readObjectId(object: unknown): string | null {
  return typeof object === 'object' &&
    object !== null &&
    'id' in object &&
    typeof object.id === 'string'
    ? object.id
    : null;
}

/** The Stripe object an event makes Billing read again; null for an event it ignores (BIL-15). */
export function eventObject(event: {
  readonly type: string;
  readonly objectId: string | null;
}): {
  readonly kind: 'session' | 'subscription' | 'invoice';
  readonly id: string;
} | null {
  const { type, objectId: id } = event;
  if (id === null) {
    return null;
  }
  if (
    type === 'checkout.session.completed' ||
    type === 'checkout.session.expired'
  ) {
    return { kind: 'session', id };
  }
  if (type.startsWith('customer.subscription.')) {
    return { kind: 'subscription', id };
  }
  return type.startsWith('invoice.') ? { kind: 'invoice', id } : null;
}

/** What an error while handling an event's `attempts`-th attempt means for it (BIL-14). */
export function afterEventError(
  attempts: number,
  error: unknown,
):
  | { readonly status: 'gone' }
  | { readonly status: 'retry' | 'failed'; readonly code: string } {
  if (isMissing(error)) {
    return { status: 'gone' };
  }
  return {
    status: attempts >= MAX_ATTEMPTS ? 'failed' : 'retry',
    code: errorCode(error),
  };
}
