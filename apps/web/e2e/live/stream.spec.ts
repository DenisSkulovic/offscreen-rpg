// W6-11 T03 cases 1 and 2. NOT RUN. A prepared story gives a published passage without funding; every
// case that needs admitted work is blocked.
import type { Page } from '@playwright/test';
import {
  FUNDING,
  PREPARED_OPENING_TITLE,
  modelCalls,
  choosePrepared,
  startAndOpen,
} from '../fixtures/first-story';
import { expect, guardContext, test } from '../fixtures/test';
import { readMe } from '../support/api';
import { must } from '../support/workspace';

const LOST = 'Live updates are unavailable. Progress may be out of date.';
const EVENTS = '**/api/stories/*/events*';

async function preparedStory(page: Page): Promise<string> {
  await choosePrepared(page, true);
  await startAndOpen(page);
  await expect(
    page.getByRole('heading', { level: 2, name: PREPARED_OPENING_TITLE }),
  ).toBeVisible();
  return must(
    new URL(page.url()).pathname.split('/').at(-1),
    'story id in the URL',
  );
}

test('a lost stream is stated, keeps the passage and does not poll a settled story', async ({
  page,
  sessions,
}) => {
  await sessions.signIn(page);
  const storyId = await preparedStory(page);
  await page.route(EVENTS, (route) => route.abort('connectionreset'));
  let reads = 0;
  page.on('request', (request) => {
    if (new URL(request.url()).pathname === `/api/stories/${storyId}`) {
      reads += 1;
    }
  });
  await page.reload();
  await expect(page.getByText(LOST)).toBeVisible();
  await expect(
    page.getByRole('heading', { level: 2, name: PREPARED_OPENING_TITLE }),
  ).toBeVisible();
  // Time bound: let the one revalidation of the loss finish, then cover the longest poll delay.
  await page.waitForTimeout(3_000);
  const settled = reads;
  await page.waitForTimeout(12_000);
  expect(reads).toBe(settled);

  await page.unroute(EVENTS);
  await expect(page.getByText(LOST)).toBeHidden({ timeout: 15_000 });
});

test('another user gets neither the story nor its stream', async ({
  page,
  sessions,
  browser,
  stack,
  egress,
}) => {
  await sessions.signIn(page, { name: 'Owner' });
  const storyId = await preparedStory(page);
  const context = await browser.newContext({ baseURL: stack.origin });
  await guardContext(context, egress);
  const other = await context.newPage();
  await sessions.signIn(other, { name: 'Other' });
  const { ownerTag } = await readMe(other.request);
  const stream = await other.request.get(
    `/api/stories/${storyId}/events?owner=${encodeURIComponent(ownerTag)}`,
    { timeout: 10_000 },
  );
  expect([403, 404]).toContain(stream.status());
  await other.goto(`/stories/${storyId}`);
  await expect(
    other.getByRole('heading', { name: /not available|not found|404/i }),
  ).toBeVisible();
  await expect(
    other.getByRole('heading', { level: 2, name: PREPARED_OPENING_TITLE }),
  ).toHaveCount(0);
  await context.close();
});

test('@quiet viewing a settled story makes no model call', async ({
  page,
  sessions,
  stack,
}) => {
  await sessions.signIn(page);
  const before = modelCalls(stack.modelLog);
  await preparedStory(page);
  await page.getByRole('link', { name: 'Journal' }).click();
  await expect(
    page.getByRole('heading', { level: 2, name: PREPARED_OPENING_TITLE }),
  ).toBeVisible();
  expect(modelCalls(stack.modelLog)).toBe(before);
});

test.fixme(`${FUNDING} a delayed step shows progress from one stream, polls on a drop and reconciles after a gap`, () => {
  void 0;
});
test.fixme(`${FUNDING} provisional text is never rendered as published`, () => {
  void 0;
});
// No product path revokes a story membership, and the player cursor needs admitted events.
test.fixme('[BLOCKED: no story membership revoke producer] revoking a member cuts the open stream', () => {
  void 0;
});
test.fixme(`${FUNDING} a stale stream cursor resets and no cross-scope data survives`, () => {
  void 0;
});
