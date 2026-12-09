// W6-11 T02 cases 5 and 6. NOT RUN.
import type { APIRequestContext } from '@playwright/test';
import {
  FUNDING,
  launchPuts,
  premiseBox,
  quoteCustom,
} from '../fixtures/first-story';
import { expect, test } from '../fixtures/test';

const HOME = '/api/stories/home';

const ownerTag = async (request: APIRequestContext): Promise<string> =>
  ((await (await request.get('/api/me')).json()) as { ownerTag: string })
    .ownerTag;

test('the API refuses a missing, malformed, duplicated or stale owner tag', async ({
  page,
  sessions,
}) => {
  await sessions.signIn(page);
  const stale = await ownerTag(page.request);
  expect((await page.request.get(HOME)).status()).toBe(428);
  // Duplicate header lines reach the server joined by a comma.
  for (const value of ['not-a-tag', `${stale}, ${stale}`]) {
    const response = await page.request.get(HOME, {
      headers: { 'x-offscreen-owner': value },
    });
    expect(response.status()).toBe(400);
    expect(await response.text()).toContain('web_owner_malformed');
  }
  await sessions.signIn(page);
  const changed = await page.request.get(HOME, {
    headers: { 'x-offscreen-owner': stale },
  });
  expect(changed.status()).toBe(409);
});

test('a switched account cannot spend from the old tab or see its draft', async ({
  page,
  sessions,
}) => {
  await sessions.signIn(page, { name: 'A' });
  const oldTag = await ownerTag(page.request);
  const puts = launchPuts(page);
  await quoteCustom(page, 'Only A wrote this.', true);
  await sessions.signIn(page, { name: 'B' });
  const newTag = await ownerTag(page.request);
  const refused = page.waitForResponse((response) => response.status() === 409);
  // Any new quote request still carries A's tag.
  await premiseBox(page).fill('Only A wrote this, edited.');
  await page.getByRole('button', { name: 'Show the cost' }).click();
  await refused;
  await expect(page.getByRole('main')).toContainText(
    'Your session needs refreshing. Reload to continue securely.',
  );
  await expect(premiseBox(page)).toHaveCount(0);
  await page.getByRole('button', { name: 'Reload' }).click();
  await expect(premiseBox(page)).toHaveValue('');
  const later: string[] = [];
  page.on('request', (request) => {
    const tag = request.headers()['x-offscreen-owner'];
    if (tag) {
      later.push(tag);
    }
  });
  await quoteCustom(page, 'A lighthouse keeper hears a second bell.', true);
  expect(later).toContain(newTag);
  expect(later).not.toContain(oldTag);
  expect(puts).toEqual([]);
});

test('a soft navigation under another session reloads the whole document', async ({
  page,
  sessions,
}) => {
  await sessions.signIn(page, { name: 'A' });
  await page.goto('/home');
  const begin = page.getByRole('link', { name: 'Begin' });
  await expect(begin).toBeVisible();
  await page.evaluate(() => Object.assign(window, { sameDocument: true }));
  await sessions.signIn(page, { name: 'B' });
  await begin.click();
  // The layout still holds A's scope; the page rendered for B must not appear inside it.
  await expect
    .poll(() => page.evaluate(() => 'sameDocument' in window).catch(() => true))
    .toBe(false);
  await expect(premiseBox(page)).toBeVisible();
});

// An out-of-order response and an unconfirmed paid command both need admitted work.
test.fixme(`${FUNDING} a pending command and a late response are not replayed to another account`, async () => {});
