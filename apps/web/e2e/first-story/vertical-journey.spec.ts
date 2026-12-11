// W6-11 T02 case 1.
import {
  beginButton,
  LONG_PREMISE,
  premiseBox,
  quoteCustom,
} from '../fixtures/first-story';
import { fundUser } from '../support/funding';
import { expect, test } from '../fixtures/test';

test('a 24,000-unit non-BMP premise can be quoted', async ({
  page,
  sessions,
}) => {
  await sessions.signIn(page);
  await quoteCustom(page, LONG_PREMISE, true);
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

// Database readbacks (one story, receipt, reservation and charge per step; exact premise round-trip)
// are not authored.
test('Begin, opening, one choice, next passage and Journal', async ({
  page,
  sessions,
  stack,
}) => {
  test.setTimeout(60_000);
  const user = await sessions.signIn(page);
  await fundUser(stack.funding, user.userId);
  await page.goto('/stories/new?scripted=true');
  await expect(page.getByText(/scripted model/i)).toBeVisible();
  await quoteCustom(page, LONG_PREMISE, true);
  await expect(page.getByText(/scripted model/i)).toBeVisible();
  await expect(
    page.getByText(/simulated for this scripted story/i),
  ).toBeVisible();
  await beginButton(page).click();
  await page.getByRole('link', { name: 'Open first scene' }).click();
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Passage 1' })).toBeVisible();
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
