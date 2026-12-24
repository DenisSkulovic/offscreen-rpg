// The membership journey through the interface (docs/product/experience/membership.md), with a
// stand-in for Stripe's side.
import { expect, test } from '../fixtures/test';

test('a person subscribes, pays and comes back a member', async ({
  page,
  go,
}) => {
  await go.toMembership();
  await page.getByRole('button', { name: 'Subscribe' }).click();
  await page.getByRole('button', { name: 'Pay' }).click();

  await expect(page.getByText('Your membership is active.')).toBeVisible();
  await expect(
    page.getByRole('button', { name: 'Manage membership' }),
  ).toBeVisible();
});
