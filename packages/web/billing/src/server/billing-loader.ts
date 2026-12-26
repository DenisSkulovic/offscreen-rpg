import 'server-only';

import {
  dehydrate,
  type DehydratedState,
  QueryClient,
} from '@tanstack/react-query';
import { requestJson } from '@offscreen/web-http/server';
import { billingOptions, billingRequest } from '../queries';

interface BillingLoaderInput {
  /** The internal API origin, resolved by the app. */
  apiOrigin: string;
  /** The incoming request's cookie header. */
  cookie: string;
  ownerTag: string;
}

/**
 * The first render's membership read, for the page's `HydrationBoundary` (BLW-1, BLW-7). A failed read is
 * left out: the screen then reads in the browser, where a refusal and an outage are told apart.
 */
export async function loadBilling({
  apiOrigin,
  cookie,
  ownerTag,
}: BillingLoaderInput): Promise<DehydratedState> {
  const client = new QueryClient();
  await client
    .query({
      ...billingOptions(ownerTag),
      queryFn: () =>
        requestJson({
          ...billingRequest(ownerTag),
          origin: apiOrigin,
          cookie,
        }),
    })
    .catch(() => undefined);
  return dehydrate(client);
}
