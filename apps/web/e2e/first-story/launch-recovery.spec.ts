// W6-11 T02 case 4. NOT RUN. A prepared selection keeps these independent of funding.
import {
  beginButton,
  launchPuts,
  quotePrepared,
} from '../fixtures/first-story';
import { expect, test } from '../fixtures/test';

test('an unsent launch stays unknown across a reload, with Begin disabled', async ({
  page,
  sessions,
}) => {
  await sessions.signIn(page);
  await page.route('**/api/stories/launches/*', (route) =>
    route.request().method() === 'PUT' ? route.abort() : route.fallback(),
  );
  const puts = launchPuts(page);
  await quotePrepared(page, true);
  await beginButton(page).click();
  const unknown = page.getByText(
    'We do not know yet whether your last story started',
  );
  await expect(unknown).toBeVisible();
  await page.reload();
  await expect(unknown).toBeVisible();
  await expect(beginButton(page)).toBeDisabled();
  await page.getByRole('link', { name: 'Check status' }).click();
  await expect(page.getByText(/We can be certain after/)).toBeVisible();
  expect(puts).toHaveLength(1);
});

test('closing the tab mid-launch recovers from server truth', async ({
  page,
  sessions,
}) => {
  await sessions.signIn(page);
  // The server receives the PUT; the page never receives the answer.
  let committed = () => {
    void 0;
  };
  const done = new Promise<void>((resolve) => (committed = resolve));
  await page.route('**/api/stories/launches/*', async (route) => {
    if (route.request().method() !== 'PUT') {
      return route.fallback();
    }
    await route.fetch();
    committed();
  });
  await quotePrepared(page, true);
  await beginButton(page).click();
  await done;
  const context = page.context();
  await page.close();
  const reopened = await context.newPage();
  await reopened.goto('/stories');
  await expect(
    reopened.getByRole('main').getByText('The Bell Beneath the Tide'),
  ).toHaveCount(1);
});

// STORY_QUOTE_TTL is 600 s in the shared stack; this needs a spec-owned stack with a short TTL.
test.fixme('after certainAfter an unsent launch is reported as not started', async ({
  page,
  sessions,
}) => {
  await sessions.signIn(page);
  await page.route('**/api/stories/launches/*', (route) =>
    route.request().method() === 'PUT' ? route.abort() : route.fallback(),
  );
  await quotePrepared(page, true);
  await beginButton(page).click();
  await page.getByRole('link', { name: 'Check status' }).click();
  await expect(
    page.getByText('This story was not started and nothing was drawn.'),
  ).toBeVisible();
});
