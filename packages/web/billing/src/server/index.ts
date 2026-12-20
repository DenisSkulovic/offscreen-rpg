import 'server-only';

import { billingViewSchema } from '@offscreen/billing/schemas';
import { ApiError } from '@offscreen/web-http';
import { requestJson } from '@offscreen/web-http/server';
import { BILLING_PATH, problemSchema, type BillingLoad } from '../wire';

export type { BillingLoad } from '../wire';

export interface BillingLoaderInput {
  /** The internal API origin, resolved by the app. */
  apiOrigin: string;
  /** The incoming request's cookie header. */
  cookie: string;
  ownerTag: string;
}

/** The membership view; `unavailable` when billing is not configured, never an invented view (BLW-1). */
export async function loadBilling(
  input: BillingLoaderInput,
): Promise<BillingLoad> {
  try {
    const view = await requestJson({
      origin: input.apiOrigin,
      cookie: input.cookie,
      path: BILLING_PATH,
      ownerTag: input.ownerTag,
      schema: billingViewSchema,
      problemSchema,
    });
    return { status: 'ready', view };
  } catch (error) {
    return error instanceof ApiError && error.status === 404
      ? { status: 'unavailable' }
      : { status: 'error' };
  }
}
