// Acceptance scenario docs/product/scenarios/one-word-story.md, scripted mode, no live model.
// Beyond the scenario: the start status, one choice, the next passage and the Journal.
import {
  journalEntry,
  openLink,
  passageText,
  startButton,
  startPosts,
  writePrompt,
  OPENING_TITLE,
  CONTINUATION_TITLE,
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
  await expect(startButton(page)).toBeEnabled();

  await startButton(page).click();
  await page.waitForURL(/\/stories\/starts\/[^/]+$/);
  // The status is read at backing-off intervals up to 15 s (STW-26), so the link may appear one read later.
  await expect(openLink(page)).toBeVisible({ timeout: 30_000 });
  expect(posts).toHaveLength(1);
  await openLink(page).click();

  await expect(
    page.getByRole('heading', { name: OPENING_TITLE }),
  ).toBeVisible();
  const opening = await passageText(page.getByRole('article'));
  const choices = page
    .getByRole('list', { name: 'What you can do' })
    .getByRole('button');
  await expect(choices.first()).toBeEnabled();
  await choices.first().click();
  await expect(
    page.getByRole('heading', { name: CONTINUATION_TITLE }),
  ).toBeVisible({
    timeout: 60_000,
  });

  await page.getByRole('link', { name: 'Journal' }).click();
  await expect(journalEntry(page, CONTINUATION_TITLE)).toHaveCount(1);
  // The Journal previews a long passage; its own page holds the exact text (SPW-29).
  await journalEntry(page, OPENING_TITLE)
    .getByRole('link', { name: 'Open passage 1' })
    .click();
  await expect(
    page.getByRole('heading', { name: OPENING_TITLE }),
  ).toBeVisible();
  expect(await passageText(page.getByRole('article'))).toBe(opening);
});
