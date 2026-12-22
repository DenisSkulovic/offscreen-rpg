// STW-43, STW-46, STW-47: the participant edits the Storyteller's instructions in its window, by
// keyboard at 320 px, and the scripted story starts with the edited text.
import { openLink, startButton, writePrompt } from '../fixtures/first-story';
import { fundUser } from '../support/funding';
import { expect, test } from '../fixtures/test';

const ADDED = 'AND ALSO THE STORYTELLER SPEAKS LIKE A PIRATE';

test('an edited storyteller prompt is sent with the start of the story @narrow', async ({
  page,
  sessions,
  stack,
}) => {
  test.setTimeout(90_000);
  const user = await sessions.signIn(page);
  await fundUser(stack.funding, user.userId);
  await writePrompt(page, 'A lamp on a cliff.');

  const choose = page.getByRole('button', { name: 'Choose a storyteller' });
  await choose.press('Enter');
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('button', { name: 'The Novelist' }).press('Enter');
  const instructions = dialog.getByRole('textbox', {
    name: 'Storyteller prompt',
  });
  const own = await instructions.inputValue();
  await instructions.press('Control+End');
  await instructions.pressSequentially(`\n${ADDED}`);
  await dialog.getByRole('button', { name: 'Select' }).press('Enter');
  await expect(dialog).toHaveCount(0);
  await expect(page.getByText(/prompt edited/)).toBeVisible();

  const started = page.waitForRequest(
    (request) =>
      request.method() === 'POST' &&
      new URL(request.url()).pathname === '/api/stories',
  );
  await startButton(page).press('Enter');
  expect((await started).postDataJSON()).toMatchObject({
    storytellerPrompt: `${own}\n${ADDED}`,
  });
  await page.waitForURL(/\/stories\/starts\//);
  await expect(openLink(page)).toBeVisible({ timeout: 30_000 });
});
