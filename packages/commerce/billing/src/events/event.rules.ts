import { errorCode, isMissing } from '../stripe/stripe-error.rules.js';

export interface EventSubject {
  readonly type: string;
  readonly objectId: string | null;
}

/** The Stripe object an event makes Billing read again. */
export interface EventObject {
  readonly kind: 'session' | 'subscription' | 'invoice';
  readonly id: string;
}

export type EventErrorDecision =
  | { readonly kind: 'gone' }
  | { readonly kind: 'retry' | 'failed'; readonly code: string };

/** An event is attempted at most this many times before it is left for an operator (BIL-88, BIL-89). */
export const MAX_ATTEMPTS = 900;

/** The id of the object an event is about, when its payload names one (BIL-79). */
export function findObjectId(object: unknown): string | undefined {
  return typeof object === 'object' &&
    object !== null &&
    'id' in object &&
    typeof object.id === 'string'
    ? object.id
    : undefined;
}

/** The object to read again, or `undefined` for an event that is ignored (BIL-15, BIL-90, BIL-139). */
export function eventObject({
  type,
  objectId: id,
}: EventSubject): EventObject | undefined {
  if (id === null) {
    return undefined;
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
  return type.startsWith('invoice.') ? { kind: 'invoice', id } : undefined;
}

/** Whether a delivered event is of a type that changes anything (BIL-15, BIL-160). */
export function isApplied({
  type,
  data,
}: {
  readonly type: string;
  readonly data: { readonly object: unknown };
}): boolean {
  const objectId = findObjectId(data.object) ?? null;
  return eventObject({ type, objectId }) !== undefined;
}

/** What an error while handling an event's `attempts`-th attempt means for it (BIL-84, BIL-86, BIL-88). */
export function afterEventError(
  attempts: number,
  error: unknown,
): EventErrorDecision {
  if (isMissing(error)) {
    return { kind: 'gone' };
  }
  return {
    kind: attempts >= MAX_ATTEMPTS ? 'failed' : 'retry',
    code: errorCode(error),
  };
}
