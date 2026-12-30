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
  // Opened while a start is still offered, so that the start itself is refused.
  const form = await go.toNewStory();
  const { limit, saved } = await control.toAccount(reader);
  await limit.amount.fill('0.000001');
  await limit.reason.fill('e2e');
  await limit.set.click();
  await expect(saved).toBeVisible();
  await form.begin.click();
  await expect(
    page.getByText('Your allowance is not enough for this.'),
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
  const form = await go.toFilledNewStory();
  await expect(page.getByText('Writing is paused for now.')).toBeVisible();
  await expect(form.begin).toBeDisabled();
});

test('an operator unfreezes an account that was frozen', async ({
  reader,
  control,
}) => {
  const screen = await control.toAccount(reader);
  await screen.freeze.open.click();
  await screen.freeze.reason.fill('e2e');
  await screen.freeze.confirm.click();
  await expect(screen.frozen).toBeVisible();
  await screen.unfreeze.open.click();
  await screen.unfreeze.reason.fill('e2e');
  await screen.unfreeze.confirm.click();
  await expect(screen.notFrozen).toBeVisible();
});

test('a freeze whose answer was lost is sent again and counts once', async ({
  reader,
  control,
}) => {
  const screen = await control.toAccount(reader);
  await control.loseNextFreezeAnswer();
  await screen.freeze.open.click();
  await screen.freeze.reason.fill('e2e');
  await screen.freeze.confirm.click();
  await expect(screen.notConfirmed).toBeVisible();
  await screen.retry.click();
  await expect(screen.alreadySaved).toBeVisible();
  await expect(screen.frozen).toBeVisible();
});

test('a person who is no operator has no Control', async ({ page, go }) => {
  await go.toControl();
  await expect(
    page.getByRole('heading', { name: 'Page not found' }),
  ).toBeVisible();
});
