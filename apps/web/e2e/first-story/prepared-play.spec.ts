// Acceptance scenario docs/product/scenarios/prepared-play.md, scripted mode, no live model.
import {
  choosePrepared,
  openLink,
  PREPARED_OPENING_TITLE,
  premiseBox,
  startButton,
  startPosts,
} from '../fixtures/first-story';
import { expect, test } from '../fixtures/test';

test('a prepared experience opens with Play and nothing to fill in', async ({
  page,
  sessions,
}) => {
  await sessions.signIn(page);
  const posts = startPosts(page);
  await choosePrepared(page);
  await expect(premiseBox(page)).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Play' })).toBeEnabled();

  await startButton(page).click();
  await page.waitForURL(/\/stories\/starts\/[^/]+$/);
  await expect(openLink(page)).toBeVisible();
  expect(posts).toHaveLength(1);
  await openLink(page).click();
  await expect(
    page
      .getByRole('article')
      .getByRole('heading', { name: PREPARED_OPENING_TITLE }),
  ).toBeVisible();
});

test('closing the tab after the start was sent recovers from the server', async ({
  page,
  sessions,
}) => {
  await sessions.signIn(page);
  let committed = () => {
    void 0;
  };
  const done = new Promise<void>((resolve) => (committed = resolve));
  // The server receives the POST; the page never receives the answer.
  await page.route('**/api/stories', async (route) => {
    if (route.request().method() !== 'POST') {
      return route.fallback();
    }
    await route.fetch();
    committed();
  });
  await choosePrepared(page);
  await startButton(page).click();
  await done;
  const context = page.context();
  await page.close();
  const reopened = await context.newPage();
  await reopened.goto('/stories');
  await expect(
    reopened.getByRole('main').getByText('The Bell Beneath the Tide'),
  ).toHaveCount(1);
});
