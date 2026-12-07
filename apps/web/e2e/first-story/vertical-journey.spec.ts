// W6-11 T02 case 1. NOT RUN.
import {
  beginButton,
  FUNDING,
  LONG_PREMISE,
  premiseBox,
  quoteCustom,
} from '../fixtures/first-story';
import { expect, test } from '../fixtures/test';

test('a 24,000-unit non-BMP premise can be quoted', async ({
  page,
  sessions,
}) => {
  await sessions.signIn(page);
  await quoteCustom(page, LONG_PREMISE);
  await expect(page.getByText('24000 / 24000')).toBeVisible();
  await expect(beginButton(page)).toBeEnabled();
});

// BLOCKED: product source keeps the premise in component state only, so no anonymous draft survives
// sign-in (owner: W6-09). /stories/new also redirects an anonymous visitor to /sign-in.
test.fixme('an anonymous draft is restored after sign-in', async ({
  page,
  sessions,
}) => {
  await page.goto('/stories/new');
  await premiseBox(page).fill(LONG_PREMISE);
  await sessions.signIn(page);
  await page.goto('/stories/new');
  await expect(premiseBox(page)).toHaveValue(LONG_PREMISE);
});

// Also needs authored writer replies in `support/model-script.ts` and database readback grants
// (one story, receipt, reservation and charge per step; exact premise round-trip): not authored.
test.fixme(`${FUNDING} Begin, opening, one choice, next passage and Journal`, async ({
  page,
  sessions,
}) => {
  await sessions.signIn(page);
  await quoteCustom(page, LONG_PREMISE);
  await beginButton(page).click();
  await page.getByRole('link', { name: 'Open first scene' }).click();
  const choices = page
    .getByRole('list', { name: 'What you can do' })
    .getByRole('button');
  await expect(choices).toHaveCount(3);
  const opening = await page.getByRole('article').innerText();
  await choices.first().click();
  await page.getByRole('button', { name: 'Read new passage' }).click();
  await expect(page.getByRole('heading', { name: 'Passage 2' })).toBeVisible();
  await page.getByRole('link', { name: 'Journal' }).click();
  await expect(page.getByRole('article')).toHaveCount(2);
  await expect(
    page.getByRole('article').filter({ hasText: 'Passage 1' }),
  ).toHaveText(opening, { useInnerText: true });
  await expect(page.getByText(/foundation/i)).toHaveCount(0);
});
