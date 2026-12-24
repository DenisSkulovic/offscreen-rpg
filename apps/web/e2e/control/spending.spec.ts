import { OPERATOR_NAME } from '../fixtures/auth';
import { expect, test } from '../fixtures/test';

test('an operator opens an account from Control', async ({ control }) => {
  const accounts = await control.toAccounts();
  await accounts.account(OPERATOR_NAME).click();
  await expect(accounts.opened.name(OPERATOR_NAME)).toBeVisible();
});

test('a person is held to the limit an operator sets', async ({
  page,
  go,
  reader,
  control,
}) => {
  const { limit, saved } = await control.toAccount(reader);
  await limit.amount.fill('0.000001');
  await limit.reason.fill('e2e');
  await limit.set.click();
  await expect(saved).toBeVisible();
  const form = await go.toNewStory();
  await form.begin.click();
  await expect(
    page.getByText('Your sponsored allowance is not enough for this.'),
  ).toBeVisible();
});

test('a person whose spending is frozen cannot begin a story', async ({
  page,
  go,
  reader,
  control,
}) => {
  const { freeze, saved } = await control.toAccount(reader);
  await freeze.open.click();
  await freeze.reason.fill('e2e');
  await freeze.confirm.click();
  await expect(saved).toBeVisible();
  const form = await go.toNewStory();
  await form.begin.click();
  await expect(page.getByText('Writing is paused for now.')).toBeVisible();
});

test('a person who is no operator has no Control', async ({ page, go }) => {
  await go.toControl();
  await expect(
    page.getByRole('heading', { name: 'Page not found' }),
  ).toBeVisible();
});
