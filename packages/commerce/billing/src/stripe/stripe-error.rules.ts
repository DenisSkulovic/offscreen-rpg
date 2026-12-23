/** What a failed Stripe call means: whether its outcome is known, and what to record. */

export type Failure =
  | { readonly status: 'retry_later' }
  | { readonly status: 'failed'; readonly code: string };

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

/** The answer to a failed call that stored nothing: try again, or Stripe refused. */
export function toFailure(error: unknown): Failure {
  return isAmbiguous(error)
    ? { status: 'retry_later' }
    : { status: 'failed', code: errorCode(error) };
}
