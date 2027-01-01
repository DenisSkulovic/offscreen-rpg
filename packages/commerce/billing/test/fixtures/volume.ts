import type { TestDatabase } from '@offscreen/db/test-database';

/**
 * 20,000 accounts with a Customer, a checkout that has ended and a subscription. `user-unlinked`
 * has a checkout and no Customer, and the Customer of `user-moved` has no subscription. Each of
 * the 20,000 also has an unfinished order to end its membership. Triggers are off for speed.
 */
export async function seedBillingVolume(admin: TestDatabase['admin']) {
  await admin.query(`
    SET session_replication_role = replica;

    INSERT INTO
      billing_operation (id, user_id, kind, state, idempotency_key, request, stripe_object_id)
    SELECT
      gen_random_uuid(),
      'user-' || number,
      'checkout',
      'succeeded',
      'key-' || number,
      '{}',
      'cs_' || number
    FROM
      generate_series(1, 20000) AS number;

    INSERT INTO
      billing_operation (id, user_id, kind, state, idempotency_key, request)
    VALUES
      (gen_random_uuid(), 'user-unlinked', 'checkout', 'succeeded', 'key-unlinked', '{}'),
      (gen_random_uuid(), 'user-moved', 'checkout', 'succeeded', 'key-moved', '{}');

    INSERT INTO
      billing_customer (user_id, stripe_customer_id)
    SELECT
      'user-' || number,
      'cus_' || number
    FROM
      generate_series(1, 20000) AS number;

    INSERT INTO
      billing_customer (user_id, stripe_customer_id)
    VALUES
      ('user-moved', 'cus_before');

    INSERT INTO
      billing_subscription (
        stripe_subscription_id, user_id, stripe_customer_id, status,
        cancel_at_period_end, livemode, sync_ticket
      )
    SELECT
      'sub_' || number,
      'user-' || number,
      'cus_' || number,
      'canceled',
      FALSE,
      FALSE,
      1
    FROM
      generate_series(1, 20000) AS number;

    INSERT INTO
      billing_membership_ending (id, user_id, finished_at)
    SELECT
      gen_random_uuid(),
      'user-' || number,
      -- One in a thousand is unfinished, as old orders stay beside them.
      CASE
        WHEN number % 1000 <> 77 THEN now()
      END
    FROM
      generate_series(1, 20000) AS number;

    SET session_replication_role = origin;

    ANALYZE billing_operation, billing_customer, billing_subscription, billing_membership_ending;
  `);
}
