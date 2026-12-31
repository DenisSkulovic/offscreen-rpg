// A database of a case's own with stored Stripe events, and a Stripe that answers every read the
// same way. Needs DB_TEST_ADMIN_URL. No call leaves the machine.
import { createTestDatabase } from '@offscreen/db/test-database';
import Stripe from 'stripe';
import { onTestFinished } from 'vitest';

export async function openEvents() {
  const database = await createTestDatabase();
  onTestFinished(database.close);
  return {
    database,
    /** A stored, unprocessed event, as a verified delivery leaves it. */
    store: async (id: string, type: string) => {
      await database.admin.query(
        `INSERT INTO billing_event (stripe_event_id, type, object_id, stripe_created_at)
         VALUES ($1, $2, 'sub_1', now())`,
        [id, type],
      );
      return `{"eventId":"${id}"}`;
    },
    read: async (id: string) => {
      const { rows } = await database.admin.query<{
        processed: boolean;
        outcome: string | null;
        attempts: number;
        last_error: string | null;
      }>(
        `SELECT processed_at IS NOT NULL AS processed, outcome, attempts, last_error
         FROM billing_event WHERE stripe_event_id = $1`,
        [id],
      );
      return rows[0];
    },
  };
}

/** Answers each request with `status`, once `held` resolves, and counts the requests. */
export function fakeStripe(status: 404 | 500, held = Promise.resolve()) {
  const calls: string[] = [];
  const error =
    status === 404
      ? { type: 'invalid_request_error', code: 'resource_missing' }
      : { type: 'api_error' };
  const stripe = new Stripe('sk_test_fake', {
    maxNetworkRetries: 0,
    httpClient: Stripe.createFetchHttpClient(async (url) => {
      calls.push(new URL(url).pathname);
      await held;
      return new Response(JSON.stringify({ error }), {
        status,
        headers: { 'content-type': 'application/json' },
      });
    }),
  });
  return { calls, stripe };
}
