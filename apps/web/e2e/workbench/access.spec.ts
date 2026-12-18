// W6-11 T04 case 1: the embedded workbench and its deep link on the real story path.
// Run: OFFSCREEN_E2E_PROFILE=workbench pnpm test:e2e workbench/access.spec.ts --workers=1
// Native designation revocation is W6-10 G02; the route faults below only show the page clearing itself.
import type { Page } from '@playwright/test';
import { z } from 'zod';
import type { TestUser } from '../fixtures/auth';
import {
  beginButton,
  launchPuts,
  modelCalls,
  premiseBox,
  quotePrepared,
  showCost,
} from '../fixtures/first-story';
import { expect, guardContext, test } from '../fixtures/test';
import type { StackState } from '../support/state';
import { readMe } from '../support/api';
import { must } from '../support/workspace';
import {
  FAILING_PREMISE,
  SLOW_PREMISE,
} from '../support/workbench-scripted-model.mjs';

test.skip(
  ({ stack }) => stack.profile !== 'workbench',
  'needs OFFSCREEN_E2E_PROFILE=workbench',
);

type PanelName = 'Documents' | 'Agent execution';

const section = z.union([
  z.object({ state: z.literal('available'), count: z.number() }),
  z.object({ state: z.literal('unavailable') }),
]);
const manifest = z.object({
  selected: z.object({ attemptId: z.string(), status: z.string() }).nullable(),
  attempts: z.array(z.object({ attemptId: z.string(), purpose: z.string() })),
  sections: z.object({ steps: section, effects: section }),
});
type Manifest = z.infer<typeof manifest>;

const panelGroup = (page: Page) =>
  page.getByRole('group', { name: 'Developer panels' });
const toggle = (page: Page, name: PanelName) =>
  panelGroup(page).getByRole('button', { name, exact: true });
const panel = (page: Page, name: PanelName) =>
  page.getByRole('complementary', { name });
const stepsRegion = (page: Page) => page.getByRole('region', { name: 'Steps' });

async function openPanel(page: Page, name: PanelName): Promise<void> {
  // A click before hydration is lost, so it is repeated until the panel shows.
  await expect(async () => {
    if ((await toggle(page, name).getAttribute('aria-pressed')) !== 'true') {
      await toggle(page, name).click();
    }
    await expect(panel(page, name)).toBeVisible({ timeout: 2_000 });
  }).toPass();
}

/** The toggles may be offered, but opening one reveals nothing and removes them. */
async function expectNoInspection(page: Page): Promise<void> {
  await expect(async () => {
    const button = toggle(page, 'Agent execution');
    if (await button.isVisible()) {
      await button.click({ timeout: 1_000 });
    }
    await expect(panelGroup(page)).toHaveCount(0, { timeout: 3_000 });
  }).toPass();
  await expect(stepsRegion(page)).toHaveCount(0);
}

const me = (page: Page) => readMe(page.request);

async function devGet(page: Page, path: string) {
  const { ownerTag } = await me(page);
  return page.request.get(`/api/dev/${path}`, {
    headers: { 'x-offscreen-owner': ownerTag },
  });
}

async function readManifest(page: Page, storyId: string): Promise<Manifest> {
  const response = await devGet(page, `stories/${storyId}/workbench`);
  expect(response.status()).toBe(200);
  return manifest.parse(await response.json());
}

async function signInInspector(
  page: Page,
  sessions: { signInKnown(page: Page, user: TestUser): Promise<void> },
  stack: StackState,
  index: 0 | 1,
): Promise<void> {
  const user = must(stack.inspectors[index], 'inspector user');
  await sessions.signInKnown(page, user);
  expect((await me(page)).id).toBe(user.userId);
}

/** Launches a custom story with inspection through the ordinary quote and Begin. */
async function startInspected(
  page: Page,
  options: { hold: boolean; premise?: string },
): Promise<string> {
  await page.goto('/stories/new');
  await premiseBox(page).fill(
    options.premise ?? 'A lighthouse keeper hears a second bell.',
  );
  await page.getByRole('checkbox', { name: 'Inspect (developer)' }).check();
  if (options.hold) {
    await page
      .getByRole('checkbox', { name: 'Hold after initialization (developer)' })
      .check();
  }
  await showCost(page);
  await beginButton(page).click();
  await page.waitForURL(/\/stories\/launches\//);
  const launchId = must(
    new URL(page.url()).pathname.split('/').at(-1),
    'story id in the URL',
  );
  const { ownerTag } = await me(page);
  const launch = await page.request.get(`/api/stories/launches/${launchId}`, {
    headers: { 'x-offscreen-owner': ownerTag },
  });
  return z.object({ storyId: z.string() }).parse(await launch.json()).storyId;
}

/** The same launch, waiting until it has stopped where a working writer stops. */
async function beginInspected(
  page: Page,
  options: { hold: boolean },
): Promise<string> {
  const storyId = await startInspected(page, options);
  // A held launch stops at ready foundations and offers the opening for review.
  await expect(
    page.getByRole('link', {
      name: options.hold ? 'Review opening cost' : 'Open first scene',
    }),
  ).toBeVisible();
  return storyId;
}

/** The agent panel shows exactly what the authorized manifest reports. */
async function expectAgentShows(page: Page, manifest: Manifest) {
  const agent = panel(page, 'Agent execution');
  await expect(agent).toContainText(
    `Status: ${String(manifest.selected?.status)}`,
  );
  expect(manifest.sections.steps.state).toBe('available');
  for (const [name, section] of [
    ['Steps', manifest.sections.steps],
    ['Tool calls', manifest.sections.effects],
  ] as const) {
    await expect(
      agent.getByRole('region', { name }).getByRole('listitem'),
    ).toHaveCount(section.state === 'available' ? section.count : 0);
  }
}

/** Every request that could change something, from now on. */
function writes(page: Page): string[] {
  const sent: string[] = [];
  page.on('request', (request) => {
    if (request.method() !== 'GET' && request.url().includes('/api/')) {
      sent.push(`${request.method()} ${request.url()}`);
    }
  });
  return sent;
}

test('a held story shows its evidence from launch through Now and the deep link, and starts nothing', async ({
  page,
  sessions,
  stack,
}) => {
  await signInInspector(page, sessions, stack, 0);
  const puts = launchPuts(page);
  const storyId = await beginInspected(page, { hold: true });
  const calls = modelCalls(stack.modelLog);
  const sent = writes(page);

  await openPanel(page, 'Agent execution');
  const manifest = await readManifest(page, storyId);
  await expectAgentShows(page, manifest);
  await openPanel(page, 'Documents');
  await expect(panel(page, 'Documents')).toContainText(
    'Document evidence is unavailable.',
  );

  await page.goto(`/stories/${storyId}`);
  await openPanel(page, 'Agent execution');
  await expectAgentShows(page, manifest);

  await page.goto(`/dev/stories/${storyId}`);
  await expect(
    page.getByRole('heading', { name: 'Story workbench' }),
  ).toBeVisible();
  await expectAgentShows(page, manifest);
  await page.getByRole('tab', { name: 'Live preview' }).click();
  await expect(page.getByText('The preview is unavailable.')).toBeVisible();

  expect(puts).toHaveLength(1);
  expect(sent).toEqual([]);
  expect(modelCalls(stack.modelLog)).toBe(calls);
});

test('the stream sends typed heartbeats that keep the panel live', async ({
  page,
  sessions,
  stack,
}) => {
  await signInInspector(page, sessions, stack, 0);
  const storyId = await beginInspected(page, { hold: true });
  await openPanel(page, 'Agent execution');
  const agent = panel(page, 'Agent execution');
  await expect(agent).toContainText('Live: live');
  const { ownerTag } = await me(page);
  // Two heartbeats take longer than the panel's 30 s silence limit.
  const frames = await page.evaluate(
    (url) =>
      new Promise<string[]>((done, fail) => {
        const source = new EventSource(url);
        const received: string[] = [];
        const timer = setTimeout(() => {
          source.close();
          fail(
            new Error(`${String(received.length)} typed heartbeats in 45 s`),
          );
        }, 45_000);
        source.addEventListener('heartbeat', (event) => {
          if (event instanceof MessageEvent && typeof event.data === 'string') {
            received.push(event.data);
          }
          if (received.length < 2) {
            return;
          }
          clearTimeout(timer);
          source.close();
          done(received);
        });
      }),
    `/api/dev/stories/${storyId}/events?owner=${encodeURIComponent(ownerTag)}`,
  );
  for (const frame of frames) {
    expect(JSON.parse(frame)).toEqual({ type: 'heartbeat' });
  }
  await expect(agent).toContainText('Live: live');
});

test('without the stream the panel still shows rows from authorized reads', async ({
  page,
  sessions,
  stack,
}) => {
  await signInInspector(page, sessions, stack, 0);
  const storyId = await beginInspected(page, { hold: true });
  await page.route('**/api/dev/stories/*/events?*', (route) => route.abort());
  await page.goto(`/stories/${storyId}`);
  await openPanel(page, 'Agent execution');
  await expect(panel(page, 'Agent execution')).toContainText(
    'Live: unavailable',
  );
  await expectAgentShows(page, await readManifest(page, storyId));
});

test('an older attempt stays selected, and the panels never remount the player screen', async ({
  page,
  sessions,
  stack,
}) => {
  await signInInspector(page, sessions, stack, 0);
  const storyId = await beginInspected(page, { hold: false });
  await openPanel(page, 'Agent execution');
  await page.getByRole('link', { name: 'Open first scene' }).click();
  const choices = page
    .getByRole('list', { name: 'What you can do' })
    .getByRole('button');
  await expect(choices).toHaveCount(3);
  const calls = modelCalls(stack.modelLog);
  const sent = writes(page);
  const passage = await page.getByRole('article').elementHandle();

  const { attempts } = await readManifest(page, storyId);
  const older = attempts.find((entry) => entry.purpose === 'initialization');
  const olderId = must(older?.attemptId, 'initialization attempt id');
  const picker = panel(page, 'Agent execution').getByRole('combobox');
  await openPanel(page, 'Agent execution');
  await picker.selectOption(olderId);

  await openPanel(page, 'Documents');
  const separator = page.getByRole('separator').first();
  const size = await separator.getAttribute('aria-valuenow');
  const sizeValue = must(size, 'separator size');
  await separator.focus();
  await page.keyboard.press('ArrowRight');
  await expect(separator).not.toHaveAttribute('aria-valuenow', sizeValue);
  await toggle(page, 'Documents').press('Enter');
  await expect(panel(page, 'Documents')).toHaveCount(0);

  // Too narrow for columns: opening one panel closes the other.
  const wide = must(page.viewportSize(), 'viewport size');
  await page.setViewportSize({ width: 800, height: wide.height });
  // The narrow layout has no separators. A press before it applies would open both.
  await expect(page.getByRole('separator')).toHaveCount(0);
  await toggle(page, 'Documents').press('Enter');
  await expect(panel(page, 'Documents')).toBeVisible();
  await expect(panel(page, 'Agent execution')).toHaveCount(0);
  await toggle(page, 'Agent execution').press('Enter');
  await expect(panel(page, 'Documents')).toHaveCount(0);
  await page.setViewportSize(wide);
  await expect(picker).toHaveValue(olderId);

  expect(await passage.evaluate((node) => node.isConnected)).toBe(true);
  expect(sent).toEqual([]);
  expect(modelCalls(stack.modelLog)).toBe(calls);

  // A new attempt arrives; the picked one stays until "Follow latest".
  await choices.first().click();
  await expect(picker.getByRole('option')).toHaveCount(attempts.length + 1);
  await expect(picker).toHaveValue(olderId);
  await page.getByRole('button', { name: 'Follow latest' }).click();
  await expect(picker).not.toHaveValue(olderId);
});

test('a running attempt is shown as running, then as published', async ({
  page,
  sessions,
  stack,
}) => {
  await signInInspector(page, sessions, stack, 0);
  await startInspected(page, { hold: false, premise: SLOW_PREMISE });
  await openPanel(page, 'Agent execution');
  const agent = panel(page, 'Agent execution');
  await expect(agent).toContainText('Status: running');
  await expect(
    page.getByRole('link', { name: 'Open first scene' }),
  ).toBeVisible({ timeout: 60_000 });
  await expect(agent).toContainText('Status: published');
});

test('a failed attempt is shown as failed, with its failure code', async ({
  page,
  sessions,
  stack,
}) => {
  await signInInspector(page, sessions, stack, 0);
  const storyId = await startInspected(page, {
    hold: false,
    premise: FAILING_PREMISE,
  });
  await openPanel(page, 'Agent execution');
  const agent = panel(page, 'Agent execution');
  await expect(agent).toContainText('Status: failed_known');
  await expect(agent).toContainText('Failure: ');
  await expectAgentShows(page, await readManifest(page, storyId));
});

test('@narrow at 320 px each panel is usable and the page still scrolls', async ({
  page,
  sessions,
  stack,
}) => {
  await signInInspector(page, sessions, stack, 0);
  await beginInspected(page, { hold: false });
  await page.getByRole('link', { name: 'Open first scene' }).click();
  const choices = page
    .getByRole('list', { name: 'What you can do' })
    .getByRole('button');
  await expect(choices).toHaveCount(3);
  const overflow = () =>
    page.evaluate(
      () =>
        document.documentElement.scrollWidth -
        document.documentElement.clientWidth,
    );

  // Short enough that even the nearly empty documents panel leaves something to scroll.
  await page.setViewportSize({ width: 320, height: 400 });
  for (const name of ['Agent execution', 'Documents'] as const) {
    await page.evaluate(() => {
      window.scrollTo(0, 0);
    });
    await openPanel(page, name);
    await expect(toggle(page, 'Documents')).toBeInViewport({ ratio: 1 });
    await expect(toggle(page, 'Agent execution')).toBeInViewport({ ratio: 1 });
    await expect(page.getByRole('complementary')).toHaveCount(1);
    await expect(page.getByRole('separator')).toHaveCount(0);
    expect(await overflow(), name).toBeLessThanOrEqual(0);

    // A wheel over the panel scrolls the page, and the last choice can be reached.
    expect(
      await page.evaluate(
        () =>
          document.documentElement.scrollHeight -
          document.documentElement.clientHeight,
      ),
    ).toBeGreaterThan(0);
    await panel(page, name).hover({ position: { x: 20, y: 20 } });
    await page.mouse.wheel(0, 400);
    await expect
      .poll(() => page.evaluate(() => window.scrollY))
      .toBeGreaterThan(0);
    await choices.last().scrollIntoViewIfNeeded();
    await expect(choices.last()).toBeInViewport({ ratio: 1 });
  }
});

test('an ordinary owner gets no capability and no inspection data', async ({
  page,
  sessions,
}) => {
  await sessions.signIn(page);
  await quotePrepared(page, true);
  await beginButton(page).click();
  await page.getByRole('link', { name: 'Open first scene' }).click();
  await expect(page.getByRole('heading', { name: 'Passage 1' })).toBeVisible();
  const storyId = must(
    new URL(page.url()).pathname.split('/').at(-1),
    'story id in the URL',
  );

  const capabilities = await devGet(page, 'capabilities');
  expect(await capabilities.json()).toMatchObject({ inspect: false });
  expect((await devGet(page, `stories/${storyId}/workbench`)).status()).toBe(
    404,
  );
  await expectNoInspection(page);
  await expect(page.getByRole('heading', { name: 'Passage 1' })).toBeVisible();

  const response = await page.goto(`/dev/stories/${storyId}`);
  expect(response?.status()).toBe(404);
  await expect(
    page.getByRole('heading', { name: 'Story workbench' }),
  ).toHaveCount(0);
});

test('an inspector gets nothing on their own story that was not designated', async ({
  page,
  sessions,
  stack,
}) => {
  await signInInspector(page, sessions, stack, 1);
  await quotePrepared(page, true);
  await beginButton(page).click();
  await page.getByRole('link', { name: 'Open first scene' }).click();
  await expect(page.getByRole('heading', { name: 'Passage 1' })).toBeVisible();
  const storyId = must(
    new URL(page.url()).pathname.split('/').at(-1),
    'story id in the URL',
  );
  expect((await devGet(page, `stories/${storyId}/workbench`)).status()).toBe(
    404,
  );
  await expectNoInspection(page);
  await expect(page.getByRole('heading', { name: 'Passage 1' })).toBeVisible();
});

test("a second inspector cannot read the first one's story, even by its ids", async ({
  page,
  browser,
  egress,
  sessions,
  stack,
}) => {
  await signInInspector(page, sessions, stack, 0);
  const storyId = await beginInspected(page, { hold: true });
  const attemptId = (await readManifest(page, storyId)).selected?.attemptId;

  const context = await browser.newContext({ baseURL: stack.origin });
  await guardContext(context, egress);
  const other = await context.newPage();
  await signInInspector(other, sessions, stack, 1);
  const { ownerTag } = await me(other);
  for (const path of [
    `stories/${storyId}/workbench`,
    `stories/${storyId}/workbench?attempt=${String(attemptId)}`,
    `stories/${storyId}/attempts/${String(attemptId)}/events`,
    `stories/${storyId}/events?owner=${encodeURIComponent(ownerTag)}`,
  ]) {
    expect((await devGet(other, path)).status(), path).toBe(404);
  }
  await other.goto(`/dev/stories/${storyId}`);
  await expect(
    other.getByRole('heading', { name: 'Story workbench' }),
  ).toHaveCount(0);
  await expect(stepsRegion(other)).toHaveCount(0);
  await context.close();
});

test('a refused re-read removes the panels and keeps the player screen', async ({
  page,
  sessions,
  stack,
}) => {
  await signInInspector(page, sessions, stack, 0);
  const storyId = await beginInspected(page, { hold: false });
  await page.getByRole('link', { name: 'Open first scene' }).click();
  await openPanel(page, 'Agent execution');
  await expect(stepsRegion(page)).toBeVisible();
  await page.route(`**/api/dev/stories/${storyId}/**`, (route) =>
    route.fulfill({ status: 404, json: { code: 'not_found' } }),
  );
  // Closing forgets what was read; opening reads and is refused.
  await toggle(page, 'Agent execution').click();
  await toggle(page, 'Agent execution').click();
  await expect(panelGroup(page)).toHaveCount(0);
  await expect(stepsRegion(page)).toHaveCount(0);
  await expect(page.getByRole('article')).toBeVisible();
});

test('another session in the same tab sees none of the previous evidence', async ({
  page,
  sessions,
  stack,
}) => {
  await signInInspector(page, sessions, stack, 0);
  const storyId = await beginInspected(page, { hold: true });
  await page.goto(`/stories/${storyId}`);
  await openPanel(page, 'Agent execution');
  await expect(stepsRegion(page)).toBeVisible();
  await signInInspector(page, sessions, stack, 1);
  await toggle(page, 'Agent execution').click();
  await toggle(page, 'Agent execution').click();
  await expect(
    page.getByText('Your session needs refreshing.', { exact: false }),
  ).toBeVisible();
  await expect(stepsRegion(page)).toHaveCount(0);
});

test('a launch that asks for inspection without permission creates no story', async ({
  page,
  sessions,
}) => {
  await sessions.signIn(page);
  // The screen offers no opt-in here; the flag is added to its own quote request.
  await page.route('**/api/stories/launch-quotes', (route) =>
    route.fallback({
      postData: JSON.stringify({
        ...z
          .record(z.string(), z.unknown())
          .parse(route.request().postDataJSON()),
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
  const cost = page.getByText(/^Up to \$/);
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

test.fixme('[HELD: W6-10 detail reads] expense of a step shows', () => {
  void 0;
});
test.fixme('[HELD: W6-10 detail reads] exact revision, body and publication change show', () => {
  void 0;
});
test.fixme('[HELD: W6-10 G02, no designation revoke producer] revoking during a preview closes the stream', () => {
  void 0;
});
