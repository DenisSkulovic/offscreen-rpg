// W6-11 T04 cases 3 to 5. NOT RUN.
import type { Page } from '@playwright/test';
import { z } from 'zod';
import { FUNDING, writePrompt, startAndOpen } from '../fixtures/first-story';
import { fundUser } from '../support/funding';
import { expect, test } from '../fixtures/test';

const DOCUMENT = '**/api/stories/*/passages/*/library/*';

async function openArchive(page: Page): Promise<string> {
  await writePrompt(page);
  await startAndOpen(page);
  await page.getByRole('link', { name: 'Archive' }).click();
  await expect(documents(page).first()).toBeVisible();
  return new URL(page.url()).pathname;
}

const documents = (page: Page) =>
  page.getByRole('navigation', { name: 'Documents' }).getByRole('link');
const viewer = (page: Page) =>
  page.getByRole('region', { name: 'Document', exact: true });

test('a delayed body of an earlier selection is never shown', async ({
  page,
  sessions,
  stack,
}) => {
  const user = await sessions.signIn(page);
  await fundUser(stack.funding, user.userId);
  await openArchive(page);
  expect(await documents(page).count()).toBeGreaterThan(1);
  let release = () => {
    void 0;
  };
  const held = new Promise<void>((resolve) => (release = resolve));
  let first = true;
  await page.route(DOCUMENT, async (route) => {
    if (route.request().url().includes('/history') || !first) {
      return route.fallback();
    }
    first = false;
    const response = await route.fetch();
    const body = z.record(z.string(), z.unknown()).parse(await response.json());
    await held;
    // The page may already have cancelled the request.
    await route
      .fulfill({ response, json: { ...body, text: 'STALE-BODY' } })
      .catch(() => undefined);
  });
  await documents(page).nth(0).click();
  await documents(page).nth(1).click();
  await expect(documents(page).nth(1)).toHaveAttribute('aria-current', 'true');
  await expect(viewer(page)).toHaveAttribute('aria-busy', 'false');
  release();
  await page.waitForLoadState('networkidle');
  await expect(page.getByText('STALE-BODY')).toHaveCount(0);
});

test('unauthenticated, unknown and unavailable stay distinct', async ({
  page,
  sessions,
  stack,
}) => {
  const user = await sessions.signIn(page);
  await fundUser(stack.funding, user.userId);
  const archive = await openArchive(page);

  await page.goto(`${archive}?passage=999999`);
  await expect(page.getByText('This is not available.')).toBeVisible();
  await expect(page.getByText('This document could not be read')).toHaveCount(
    0,
  );

  // The first view is read on the server (LW-10), so an unavailable read is injected into a browser read.
  // A click before the page is interactive loads the document on the server too, hence the wait.
  await page.goto(archive, { waitUntil: 'networkidle' });
  await page.route(DOCUMENT, (r) => r.fulfill({ status: 503, body: '{}' }));
  await documents(page).first().click();
  await expect(page.getByText('This document could not be read')).toBeVisible();
  await expect(page.getByText('This is not available.')).toHaveCount(0);
  await page.unroute(DOCUMENT);

  await page.context().clearCookies();
  await page.goto(archive);
  await expect(page).toHaveURL(/\/sign-in/);
});

test('a re-login or another account leaves no earlier body on screen', async ({
  page,
  sessions,
  stack,
}) => {
  const user = await sessions.signIn(page, { name: 'A' });
  await fundUser(stack.funding, user.userId);
  await openArchive(page);
  await documents(page).nth(0).click();
  await expect(viewer(page)).toHaveAttribute('aria-busy', 'false');
  const body = await viewer(page).innerText();
  await sessions.signIn(page, { name: 'B' });
  await documents(page).nth(1).click();
  await expect(page.getByText(body, { exact: true })).toHaveCount(0);
  await page.reload();
  await expect(page.getByText(body, { exact: true })).toHaveCount(0);
});

// P-08 renderer half in a real browser. No product path writes a hostile document into a story without
// funding, so the text of a real archive response is replaced; the stored-document half is below.
test('hostile Markdown renders as safe text without a network request', async ({
  page,
  context,
  sessions,
  stack,
}) => {
  const user = await sessions.signIn(page);
  await fundUser(stack.funding, user.userId);
  await openArchive(page);
  const hostile = [
    '<img src="https://tracker.example.com/raw.png" onerror="window.__ran=1">',
    '<script>window.__ran=1</script>',
    '[script link](javascript:window.__ran=1)',
    '![pixel](https://tracker.example.com/pixel.png)',
    '[private](http://169.254.169.254/latest/meta-data)',
    '[outside](https://example.com/page)',
  ].join('\n\n');
  await page.route(DOCUMENT, async (route) => {
    if (route.request().url().includes('/history')) {
      return route.fallback();
    }
    const response = await route.fetch();
    const body = z.record(z.string(), z.unknown()).parse(await response.json());
    await route.fulfill({
      response,
      json: { ...body, path: 'probe.md', text: hostile },
    });
  });
  const outside: string[] = [];
  context.on('request', (request) => {
    if (new URL(request.url()).hostname !== '127.0.0.1') {
      outside.push(request.url());
    }
  });
  await documents(page).first().click();
  await expect(viewer(page).getByText('[image: pixel]')).toBeVisible();
  await expect(viewer(page).locator('img, script')).toHaveCount(0);
  await expect(
    viewer(page).getByRole('link', { name: 'script link' }),
  ).toHaveCount(0);
  await expect(viewer(page).getByRole('link', { name: 'private' })).toHaveCount(
    0,
  );
  await expect(
    viewer(page).getByRole('link', { name: 'outside' }),
  ).toBeVisible();
  expect(await page.evaluate(() => '__ran' in window)).toBe(false);
  expect(outside).toEqual([]);
});

test.fixme(`${FUNDING} a stored hostile document written by a story renders as safe text`, () => {
  void 0;
});
test.fixme('[BLOCKED: no stack with the fixture user in DEV_INSPECTORS] a player/developer switch shows no stale body or prefetch', () => {
  void 0;
});
// A launch with references is a custom launch, which admits a writer step.
test.fixme(`${FUNDING} a source revoke racing a catalogue launch has one acquisition order (browser and 20 API races)`, () => {
  void 0;
});
