// Acceptance scenario docs/product/scenarios/long-callback.md, scripted mode, no live model.
// A story of two hundred passages cannot be played through the scripted stack, so the browser checks
// the part the participant sees: a chosen option leads to the next passage and the Journal shows the
// earlier passage exactly as published. The recall by research is checked by the Story Play suites.
import {
  writePrompt,
  journalEntry,
  passageText,
  OPENING_TITLE,
  startAndOpen,
  CONTINUATION_TITLE,
} from '../fixtures/first-story';
import { expect, test } from '../fixtures/test';
import { fundUser } from '../support/funding';

test('the Journal shows an earlier passage exactly as it was published', async ({
  page,
  sessions,
  stack,
}) => {
  test.setTimeout(90_000);
  const user = await sessions.signIn(page);
  await fundUser(stack.funding, user.userId);
  await writePrompt(page);
  await startAndOpen(page);
  const first = await passageText(page.getByRole('article'));
  const choices = page
    .getByRole('list', { name: 'What you can do' })
    .getByRole('button');
  await choices.first().click();
  await expect(
    page.getByRole('heading', { name: CONTINUATION_TITLE }),
  ).toBeVisible({
    timeout: 60_000,
  });
  await page.getByRole('link', { name: 'Journal' }).click();
  // The list shows previews; each passage opens on its own page in its exact original text (SPW-29).
  await journalEntry(page, OPENING_TITLE)
    .getByRole('link', { name: 'Open passage 1' })
    .click();
  expect(await passageText(page.getByRole('article'))).toBe(first);
});
