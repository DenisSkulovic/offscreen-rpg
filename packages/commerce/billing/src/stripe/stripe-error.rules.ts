export type Failure =
  | { readonly kind: 'retry_later' }
  | { readonly kind: 'failed'; readonly code: string };

/** What Billing reads of a Stripe SDK error, from either SDK build (CJS or ESM). */
interface StripeFailure {
  readonly type: string;
  readonly rawType?: string | undefined;
  readonly code?: string | undefined;
  readonly statusCode?: number | undefined;
}

/**
 * A server error Stripe answered, rather than a lost connection. Stripe saves it under the
 * idempotency key and replays it unchanged, so replaying the key cannot help (BIL-46, BIL-62).
 */
export const SAVED_SERVER_ERROR = 'api_error';

/** A Stripe SDK error, recognized by its `type` (the SDK's class name), not by class identity. */
export function stripeFailure(error: unknown): StripeFailure | undefined {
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
  return undefined;
}

export function isSavedServerError(error: unknown): boolean {
  // Typed by Stripe itself; a 502 or 503 from a proxy on the way carries no Stripe type.
  return stripeFailure(error)?.rawType === SAVED_SERVER_ERROR;
}

/** Whether the call may have taken effect at Stripe (BIL-61). */
export function isAmbiguous(error: unknown): boolean {
  const failure = stripeFailure(error);
  if (failure === undefined) {
    return true;
  }
  const status = failure.statusCode;
  return (
    status === undefined || status >= 500 || status === 429 || status === 409
  );
}

/** Stripe's error code, or the error's name; never its message (BIL-87). */
export function errorCode(error: unknown): string {
  const failure = stripeFailure(error);
  if (failure !== undefined) {
    return failure.code ?? failure.rawType ?? failure.type;
  }
  return error instanceof Error ? error.name : 'unknown_error';
}

export function isMissing(error: unknown): boolean {
  return stripeFailure(error)?.code === 'resource_missing';
}

/** The answer to a failed call that stored nothing: try again, or Stripe refused (BIL-60, BIL-67, BIL-74, BIL-75). */
export function toFailure(error: unknown): Failure {
  return isAmbiguous(error)
    ? { kind: 'retry_later' }
    : { kind: 'failed', code: errorCode(error) };
}
