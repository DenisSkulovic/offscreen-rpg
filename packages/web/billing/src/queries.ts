import { queryOptions } from '@tanstack/react-query';
import { billingViewSchema } from '@offscreen/billing/schemas';
import { problemSchema, requestJson } from '@offscreen/web-http';
import { redirectSchema } from './wire';

const BILLING_PATH = '/api/billing';

/** The membership read, for whoever sends it: the browser, or the server with the participant's cookie. */
export const billingRequest = (ownerTag: string) => ({
  path: BILLING_PATH,
  ownerTag,
  schema: billingViewSchema,
  problemSchema,
});

export const billingOptions = (ownerTag: string) =>
  queryOptions({
    queryKey: ['billing', ownerTag, 'membership'],
    queryFn: ({ signal }) =>
      requestJson({ ...billingRequest(ownerTag), signal }),
  });

interface CommandCall {
  ownerTag: string;
  /** Aborted when the session scope ends. */
  signal?: AbortSignal | undefined;
}

export type PaymentPage = 'checkout' | 'portal';

/** The address of the payment service's page. */
export const openPaymentPage = (
  page: PaymentPage,
  { ownerTag, signal }: CommandCall,
) =>
  requestJson({
    path: `${BILLING_PATH}/${page}`,
    method: 'POST',
    ownerTag,
    schema: redirectSchema,
    problemSchema,
    ...(signal && { signal }),
  });

/** Asks the payment service for the membership, and answers the view that follows. */
export const confirmMembership = ({ ownerTag, signal }: CommandCall) =>
  requestJson({
    path: `${BILLING_PATH}/refresh`,
    method: 'POST',
    ownerTag,
    schema: billingViewSchema,
    problemSchema,
    ...(signal && { signal }),
  });
