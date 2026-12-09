// W6-11 T02 cases 7 and 8. NOT RUN.
import {
  beginButton,
  FUNDING,
  launchPuts,
  premiseBox,
  quoteCustom,
} from '../fixtures/first-story';
import { expect, test } from '../fixtures/test';

// A player with no Usage account gets the public code `forbidden` by design
// (apps/api/src/http/refusal-codes.ts), so the generic refusal is shown.
test('an unfunded Begin is refused once and not retried', async ({
  page,
  sessions,
}) => {
  await sessions.signIn(page);
  const puts = launchPuts(page);
  await quoteCustom(page, 'A lighthouse keeper hears a second bell.', true);
  await beginButton(page).dblclick();
  await expect(
    page.getByText('This could not be started. Nothing was sent twice.'),
  ).toBeVisible();
  await expect(page.getByText('We do not know yet')).toHaveCount(0);
  expect(puts).toHaveLength(1);
  await page.goto('/stories/new');
  await expect(page.getByRole('link', { name: 'Check status' })).toHaveCount(0);
});

test('editing the selection withdraws the displayed cost', async ({
  page,
  sessions,
}) => {
  await sessions.signIn(page);
  await quoteCustom(page, 'A lighthouse keeper hears a second bell.', true);
  await premiseBox(page).fill('A different story.');
  await expect(page.getByRole('region', { name: 'Cost' })).toHaveCount(0);
  await expect(beginButton(page)).toBeDisabled();
});

test.fixme(`${FUNDING} two tabs choosing at one boundary admit one; the loser keeps the old passage`, async ({
  page,
  context,
  sessions,
}) => {
  await sessions.signIn(page);
  await quoteCustom(page, 'A lighthouse keeper hears a second bell.', true);
  await beginButton(page).click();
  await page.getByRole('link', { name: 'Open first scene' }).click();
  const other = await context.newPage();
  await other.goto(page.url());
  const first = (tab: typeof page) =>
    tab
      .getByRole('list', { name: 'What you can do' })
      .getByRole('button')
      .first();
  await expect(first(other)).toBeEnabled();
  await first(page).click();
  const lost = other.waitForResponse((response) => response.status() === 409);
  await first(other).click();
  await lost;
  await expect(other.getByRole('heading', { name: 'Passage 1' })).toBeVisible();
});

// The mid-flight cap change and the expired quote also need a spec-owned stack (route or TTL change).
test.fixme(`${FUNDING} a changed or expired quote keeps the displayed cap and spends nothing`, async () => {});
