// W6-11 T02 case 3. NOT RUN. The social sign-in request is fulfilled in the browser; GitHub is never
// contacted.
import type { Page } from '@playwright/test';
import { z } from 'zod';
import { expect, test } from '../fixtures/test';

async function requestedCallback(page: Page, query: string): Promise<string> {
  await page.route('**/api/auth/sign-in/social', (route) =>
    route.fulfill({ status: 500, json: {} }),
  );
  await page.goto(`/sign-in${query}`);
  const sent = page.waitForRequest('**/api/auth/sign-in/social');
  // Named: `next dev` adds its own tools button to the page.
  await page.getByRole('button', { name: 'Continue with GitHub' }).click();
  return z
    .object({ callbackURL: z.string() })
    .parse((await sent).postDataJSON()).callbackURL;
}

for (const [returnTo, expected] of [
  ['/stories/new', '/stories/new'],
  ['https://example.com/', '/home'],
  ['//example.com', '/home'],
  ['/account', '/account'],
] as const) {
  test(`returnTo ${returnTo} leads to ${expected}`, async ({ page }) => {
    expect(
      await requestedCallback(
        page,
        `?returnTo=${encodeURIComponent(returnTo)}`,
      ),
    ).toBe(expected);
  });
}

test('a cancelled OAuth return says sign-in was not completed', async ({
  page,
}) => {
  await page.goto('/sign-in?error=signin');
  await expect(page.getByRole('alert').first()).toContainText(
    'Sign-in was not completed',
  );
});

test('an expired session returns to sign-in', async ({ page, sessions }) => {
  await sessions.signIn(page);
  await page.goto('/home');
  await page.context().clearCookies();
  await page.reload();
  await expect(page).toHaveURL(/\/sign-in/);
});

// The 503 is a server-side fetch of the web process; it needs a spec-owned stack with the API stopped.
test.fixme('an unavailable /me is not shown as a logout', async ({
  page,
  sessions,
}) => {
  await sessions.signIn(page);
  await page.goto('/home');
  await expect(page).not.toHaveURL(/\/sign-in/);
});
