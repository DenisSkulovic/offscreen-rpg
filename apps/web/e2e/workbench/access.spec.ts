// W6-11 T04 case 1. NOT RUN. The shared stack sets no DEV_INSPECTORS, so only refusals run here.
// A positive case needs a stack booted with DEV_INSPECTORS naming the fixture user: ids are minted after
// boot and the session fixture takes none, and a second stack needs its own PostgreSQL instance.
import { beginButton, FUNDING, quotePrepared } from '../fixtures/first-story';
import { expect, test } from '../fixtures/test';

const INSPECTOR = '[BLOCKED: no stack with the fixture user in DEV_INSPECTORS]';

test('an ordinary owner has no workbench and no inspection data', async ({
  page,
  sessions,
}) => {
  await sessions.signIn(page);
  await quotePrepared(page);
  await beginButton(page).click();
  await page.getByRole('link', { name: 'Open first scene' }).click();
  await expect(page.getByRole('heading', { name: 'Passage 1' })).toBeVisible();
  const storyId = new URL(page.url()).pathname.split('/').at(-1) as string;
  const { ownerTag } = (await (await page.request.get('/api/me')).json()) as {
    ownerTag: string;
  };
  const headers = { 'x-offscreen-owner': ownerTag };

  const capabilities = await page.request.get('/api/dev/capabilities', {
    headers,
  });
  expect(await capabilities.json()).toMatchObject({ inspect: false });
  const manifest = await page.request.get(
    `/api/dev/stories/${storyId}/workbench`,
    { headers },
  );
  expect(manifest.status()).toBe(404);

  const response = await page.goto(`/dev/stories/${storyId}`);
  expect(response?.status()).toBe(404);
  await expect(
    page.getByRole('heading', { name: 'Story workbench' }),
  ).toHaveCount(0);
});

test('a launch that asks for inspection without permission creates no story', async ({
  page,
  sessions,
}) => {
  await sessions.signIn(page);
  // The screen has no opt-in control; the flag is added to its own quote request.
  await page.route('**/api/stories/launch-quotes', (route) =>
    route.fallback({
      postData: JSON.stringify({
        ...(route.request().postDataJSON() as object),
        inspect: true,
      }),
    }),
  );
  const refusals: number[] = [];
  page.on('response', (response) => {
    const method = response.request().method();
    if (method !== 'GET' && response.status() === 403) {
      refusals.push(response.status());
    }
  });
  await page.goto('/stories/new');
  await page.getByRole('radio', { name: /The Bell Beneath the Tide/ }).check();
  await page.getByRole('button', { name: 'Show the cost' }).click();
  const cost = page.getByRole('region', { name: 'Cost' });
  await expect(
    cost.or(page.getByRole('main').getByRole('alert')),
  ).toBeVisible();
  if (await cost.isVisible()) {
    await beginButton(page).click();
  }
  await expect.poll(() => refusals.length).toBeGreaterThan(0);
  await page.goto('/stories');
  await expect(page.getByText('No stories yet')).toBeVisible();
});

// Page names for the author: heading "Story workbench"; select "Attempt"; tabs "Execution" and
// "Live preview"; regions "Steps" and "Tool calls".
test.fixme(`${INSPECTOR} ${FUNDING} steps, attempts, expense, revisions and publications show`, async () => {});
test.fixme(`${INSPECTOR} switching tabs admits nothing and calls no model`, async () => {});
test.fixme(`${INSPECTOR} a second developer gets nothing on a non-designated story`, async () => {});
test.fixme(`${INSPECTOR} [BLOCKED: no designation revoke producer] revoking during a preview closes the stream`, async () => {});
