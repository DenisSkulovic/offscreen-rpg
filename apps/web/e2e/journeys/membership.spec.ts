// The membership journey through the interface (docs/product/experience/membership.md), with a
// stand-in for Stripe's side.
import { expect, test } from '../fixtures/test';
import { paymentScreen } from '../screens/membership.screen';

test('a person subscribes, pays and comes back a member', async ({
  page,
  go,
}) => {
  const membership = await go.toMembership();
  await membership.subscribe.click();
  await paymentScreen(page).pay.click();

  await expect(page.getByText('Your membership is active.')).toBeVisible();
  await expect(membership.manage).toBeVisible();
});
