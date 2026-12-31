import { expect, test } from '../fixtures/test';
import { newStoryScreen } from '../screens/new-story.screen';

test('an ended session leads to sign-in', async ({ page, go }) => {
  await go.toHome();
  await page.context().clearCookies();
  await page.reload();
  await expect(page).toHaveURL(/\/sign-in/);
});

test('signing out ends the session', async ({ page, go }) => {
  await go.toAccountSettings();
  await page.getByRole('button', { name: 'Sign out' }).click();
  await expect(page).toHaveURL(/\/sign-in/);
  await page.goto('/home');
  await expect(page).toHaveURL(/\/sign-in/);
});

test('a prompt being written is there again when its writer signs in after the session ended', async ({
  page,
  go,
  people,
  reader,
}) => {
  const premise = '  A prompt that took an hour.\n\nKeep every character. ';
  const form = await go.toNewStory({ premise });
  await page.context().clearCookies();
  await form.begin.click();
  await expect(page.getByRole('main')).toContainText(
    'What you wrote is kept in this tab for your account.',
  );
  await page.getByRole('button', { name: 'Reload' }).click();
  await expect(page).toHaveURL(/\/sign-in/);
  await people.signInAgain(page.context(), reader);
  await page.goto('/stories/new');
  await expect(form.premise).toHaveValue(premise);
});

test('a tab of the account before cannot start a story, and shows none of its draft', async ({
  page,
  go,
  people,
}) => {
  const form = await go.toNewStory({
    premise: 'Only the first account wrote this.',
  });
  await people.signIn(page.context(), { name: 'Second account' });
  await form.begin.click();
  await expect(page.getByRole('main')).toContainText(
    'Your session needs refreshing. Reload to continue securely.',
  );
  await page.getByRole('button', { name: 'Reload' }).click();
  await expect(form.premise).toHaveValue('');
});

test('a soft navigation under another session reloads the whole document', async ({
  page,
  go,
  people,
}) => {
  await go.toHome();
  await page.evaluate(() => Object.assign(window, { sameDocument: true }));
  await people.signIn(page.context(), { name: 'Second account' });
  await page.getByRole('link', { name: 'Begin' }).click();
  await expect(newStoryScreen(page).premise).toBeVisible();
  expect(await page.evaluate(() => 'sameDocument' in window)).toBe(false);
});

test('signing out in a tab of the account before leaves the newer session, and asks for a reload', async ({
  page,
  go,
  people,
}) => {
  await go.toAccountSettings();
  const newer = await people.signIn(page.context(), { name: 'Second account' });
  await page.getByRole('button', { name: 'Sign out' }).click();
  await expect(page.getByRole('main')).toContainText(
    'Your session needs refreshing. Reload to continue securely.',
  );
  await page.getByRole('button', { name: 'Reload' }).click();
  await expect(page.getByRole('main')).toContainText(newer.name);
});

test('signing out in one tab hides what another tab shows, without it being touched', async ({
  page,
  go,
}) => {
  await go.toAccountSettings();
  const other = await page.context().newPage();
  await other.goto('/account');
  await other.getByRole('button', { name: 'Sign out' }).click();
  await expect(other).toHaveURL(/\/sign-in/);
  await expect(page.getByRole('main')).toContainText(
    'Your session needs refreshing. Reload to continue securely.',
  );
});

test('a closed account is restored by its owner signing in, and the other sessions stay ended', async ({
  page,
  reader,
  people,
  sessions,
  openBrowser,
}) => {
  const other = await openBrowser();
  await people.signInAgain(other.context, reader);
  await sessions.closeAccount(reader.userId);
  await people.signInAgain(page.context(), reader);
  await page.goto('/stories');
  await expect(page).toHaveURL(/\/restore-account$/);
  await page.getByRole('button', { name: 'Restore my account' }).press('Enter');
  await expect(page).toHaveURL(/\/home$/);
  await other.page.goto('/home');
  await expect(other.page).toHaveURL(/\/sign-in/);
});
