// W6-11 T03 cases 1 and 2. NOT RUN. A scripted story is funded for the signed-in user; every
// case that needs a delayed or live step is blocked.
import type { Page } from '@playwright/test';
import {
  FUNDING,
  OPENING_TITLE,
  modelCalls,
  writePrompt,
  startAndOpen,
} from '../fixtures/first-story';
import { expect, guardContext, test } from '../fixtures/test';
import { readMe } from '../support/api';
import { must } from '../support/workspace';
import { fundUser } from '../support/funding';

const LOST = 'Live updates are unavailable. Progress may be out of date.';
const EVENTS = '**/api/stories/*/events*';

async function openedStory(page: Page): Promise<string> {
  await writePrompt(page);
  await startAndOpen(page);
  await expect(
    page.getByRole('heading', { level: 2, name: OPENING_TITLE }),
  ).toBeVisible();
  return must(
    new URL(page.url()).pathname.split('/').at(-1),
    'story id in the URL',
  );
}

test('a lost stream is stated, keeps the passage and does not poll a settled story', async ({
  page,
  sessions,
  stack,
}) => {
  const user = await sessions.signIn(page);
  await fundUser(stack.funding, user.userId);
  const storyId = await openedStory(page);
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
    page.getByRole('heading', { level: 2, name: OPENING_TITLE }),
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
  const owner = await sessions.signIn(page, { name: 'Owner' });
  await fundUser(stack.funding, owner.userId);
  const storyId = await openedStory(page);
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
    other.getByRole('heading', { level: 2, name: OPENING_TITLE }),
  ).toHaveCount(0);
  await context.close();
});

test('@quiet viewing a settled story makes no model call', async ({
  page,
  sessions,
  stack,
}) => {
  const user = await sessions.signIn(page);
  await fundUser(stack.funding, user.userId);
  await openedStory(page);
  const before = modelCalls(stack.modelLog);
  await page.getByRole('link', { name: 'Journal' }).click();
  await expect(
    page.getByRole('heading', { level: 2, name: OPENING_TITLE }),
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
