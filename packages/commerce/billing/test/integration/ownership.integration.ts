// Whose rows Billing reads and writes, and that the schema holds none of live mode.
import { count, sql } from 'drizzle-orm';
import { expect, test } from 'vitest';
import {
  billingCustomer,
  billingEvent,
  billingInvoice,
  billingSubscription,
} from '../../src/db/tables/billing.table.js';
import { newUser, openWorld } from '../fixtures/billing-world.js';
import type { World } from '../fixtures/billing-world.js';
import { RETURN_URL } from '../fixtures/facts.js';

/** The rows of each table that belongs to Usage or Entitlements. */
async function countForeignRows(world: World): Promise<Record<string, number>> {
  const counted = await Promise.all(
    [
      'usage_account',
      'usage_freeze_change',
      'usage_limit',
      'usage_operation',
      'entitlement_feature',
      'entitlement_change',
    ].map(async (table) => {
      const [row] = await world.database.owner
        .select({ rows: count() })
        .from(sql`${sql.identifier(table)}`);
      return [table, row?.rows ?? -1] as const;
    }),
  );
  return Object.fromEntries(counted);
}

test('BIL-21 BIL-73 another account sees nothing and opens no portal', async () => {
  const world = await openWorld();
  const { subscription } = await world.subscribe();
  await world.deliver('customer.subscription.created', subscription);
  const other = newUser();

  const view = await world.membership.readBilling(other);
  const portal = await world.checkout.openPortal({
    userId: other,
    returnUrl: RETURN_URL,
  });

  expect(view).toMatchObject({
    membership: 'not_member',
    subscription: null,
    latestInvoice: null,
    canManage: false,
  });
  expect(portal).toStrictEqual({ kind: 'no_customer' });
  expect(world.fake.count('POST', '/v1/billing_portal/sessions')).toBe(0);
});

test.each([
  { name: 'billing_customer', table: billingCustomer },
  { name: 'billing_event', table: billingEvent },
  { name: 'billing_subscription', table: billingSubscription },
  { name: 'billing_invoice', table: billingInvoice },
])('BIL-30 $name refuses a live-mode row', async ({ name, table }) => {
  const world = await openWorld();
  const { subscription } = await world.subscribe();
  await world.deliver('customer.subscription.created', subscription);

  const written = world.database.owner
    .update(table)
    .set({ livemode: true })
    .execute();

  await expect(written).rejects.toMatchObject({
    cause: { constraint: `${name}_livemode_check` },
  });
});

test('BIL-34 a membership changes no row of Usage or Entitlements', async () => {
  const world = await openWorld();
  const before = await countForeignRows(world);
  const { userId, subscription } = await world.subscribe();

  await world.deliver('customer.subscription.created', subscription);

  const { membership } = await world.membership.readBilling(userId);
  expect(membership).toBe('member');
  expect(await countForeignRows(world)).toStrictEqual(before);
});
