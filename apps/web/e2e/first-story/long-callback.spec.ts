// Acceptance scenario docs/product/scenarios/long-callback.md, scripted mode, no live model.
// A story of two hundred passages cannot be played through the scripted stack, so the browser checks
// the part the participant sees: a chosen option leads to the next passage and the Journal shows the
// earlier passage exactly as published. The recall by research is checked by the Story Play suites.
import {
  choosePrepared,
  PREPARED_OPENING_TITLE,
  startAndOpen,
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
  await choosePrepared(page);
  await startAndOpen(page);
  const first = await page.getByRole('article').innerText();
  const choices = page
    .getByRole('list', { name: 'What you can do' })
    .getByRole('button');
  await choices.first().click();
  await expect(page.getByRole('heading', { name: 'Passage 2' })).toBeVisible({
    timeout: 60_000,
  });
  await page.getByRole('link', { name: 'Journal' }).click();
  await expect(
    page.getByRole('article').filter({ hasText: PREPARED_OPENING_TITLE }),
  ).toHaveText(first, { useInnerText: true });
});
