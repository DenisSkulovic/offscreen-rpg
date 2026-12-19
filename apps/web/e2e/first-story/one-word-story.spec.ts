// Acceptance scenario docs/product/scenarios/one-word-story.md, scripted mode, no live model.
// Beyond the scenario: the start status, one choice, the next passage and the Journal.
import {
  openLink,
  startButton,
  startPosts,
  writePrompt,
} from '../fixtures/first-story';
import { fundUser } from '../support/funding';
import { expect, test } from '../fixtures/test';

test('a one-word prompt begins a story: status, passage, choice, next passage, Journal', async ({
  page,
  sessions,
  stack,
}) => {
  test.setTimeout(90_000);
  const user = await sessions.signIn(page);
  await fundUser(stack.funding, user.userId);
  const posts = startPosts(page);
  await writePrompt(page, 'BAH');
  await expect(
    page.getByText(/simulated: a scripted story is not charged/i),
  ).toBeVisible();
  await expect(startButton(page)).toBeEnabled();

  await startButton(page).click();
  await page.waitForURL(/\/stories\/starts\/[^/]+$/);
  await expect(openLink(page)).toBeVisible();
  expect(posts).toHaveLength(1);
  await openLink(page).click();

  await expect(page.getByRole('heading', { name: 'Passage 1' })).toBeVisible();
  const opening = await page.getByRole('article').innerText();
  const choices = page
    .getByRole('list', { name: 'What you can do' })
    .getByRole('button');
  await expect(choices.first()).toBeEnabled();
  await choices.first().click();
  await expect(page.getByRole('heading', { name: 'Passage 2' })).toBeVisible({
    timeout: 60_000,
  });

  await page.getByRole('link', { name: 'Journal' }).click();
  await expect(page.getByRole('article')).toHaveCount(2);
  await expect(
    page.getByRole('article').filter({ hasText: 'Passage 1' }),
  ).toHaveText(opening, { useInnerText: true });
});
