import { http, HttpResponse } from 'msw';
import { server } from '../server';

export const CHECKOUT_URL = 'https://checkout.stripe.com/c/pay/cs_test_1';
export const PORTAL_URL = 'https://billing.stripe.com/p/session/test_1';

/**
 * Answers one billing command with `answer`, but only once the case releases it, and records
 * the owner tag of every request that arrived.
 */
export function holdPost(
  command: 'checkout' | 'portal' | 'refresh',
  answer: () => Response,
) {
  const owners: (string | null)[] = [];
  const gate = Promise.withResolvers<null>();
  server.use(
    http.post(`*/api/billing/${command}`, async ({ request }) => {
      owners.push(request.headers.get('x-offscreen-owner'));
      await gate.promise;
      return answer();
    }),
  );
  return {
    owners,
    release: () => {
      gate.resolve(null);
    },
  };
}

export const refusal = (status: number, code: string) => () =>
  HttpResponse.json({ status, code }, { status });
