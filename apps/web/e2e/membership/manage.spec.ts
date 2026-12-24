import {
  arrangeMembership,
  failRenewal,
  readSubscription,
} from '../fixtures/memberships';
import { expect, test } from '../fixtures/test';
import { paymentScreen, portalScreen } from '../screens/membership.screen';

test('a checkout left unpaid is the one Subscribe opens again', async ({
  page,
  go,
}) => {
  const membership = await go.toMembership();
  await membership.subscribe.click();
  await expect(paymentScreen(page).pay).toBeVisible();
  const checkout = page.url();
  await paymentScreen(page).back.click();
  const again = await go.backAtMembership();
  await expect(
    page.getByText('You have a checkout in progress.'),
  ).toBeVisible();
  await again.subscribe.click();
  await expect(page).toHaveURL(checkout);
});

test('a cancelled membership says when it ends', async ({
  page,
  go,
  reader,
  stack,
}) => {
  await arrangeMembership(stack, reader);
  const membership = await go.toMembership();
  await membership.manage.click();
  await portalScreen(page).cancel.click();
  await expect
    .poll(async () => (await readSubscription(reader))?.cancelAtPeriodEnd)
    .toBe(true);
  await portalScreen(page).back.click();
  await expect(page.getByText(/It ends on/)).toBeVisible();
});

test('a failed payment asks the member for attention', async ({
  page,
  go,
  reader,
  stack,
}) => {
  await arrangeMembership(stack, reader);
  await failRenewal(stack, reader);
  const membership = await go.toMembership();
  await expect(page.getByText('Your membership needs attention')).toBeVisible();
  await expect(membership.manage).toBeVisible();
});
