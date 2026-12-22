// W6-11 T05. NOT RUN. Cases 3 and the Redis/API half of 5 run on a spec-owned stack with a funded
// player; every case with a delayed scripted send is blocked.
import type { Browser, Page } from '@playwright/test';
import { createSessions } from '../fixtures/auth';
import {
  startButton,
  openLink,
  FUNDING,
  OPENING_TITLE,
  modelCalls,
  writePrompt,
  startAndOpen,
} from '../fixtures/first-story';
import { expect, guardContext, test } from '../fixtures/test';
import {
  FAULT_DATABASE,
  startFaultStack,
  type FaultStack,
} from '../support/faults';
import { fundUser } from '../support/funding';

async function player(
  browser: Browser,
  fault: FaultStack,
  refused: string[],
): Promise<{ page: Page; close: () => Promise<void> }> {
  const context = await browser.newContext({ baseURL: fault.stack.origin });
  await guardContext(context, refused);
  const page = await context.newPage();
  const sessions = createSessions(fault.stack);
  const user = await sessions.signIn(page);
  await fundUser(fault.stack.funding, user.userId);
  return {
    page,
    close: async () => {
      await context.close();
      await sessions.close();
    },
  };
}

// One second stack at a time.
test.describe.configure({ mode: 'serial' });

test.describe('on a spec-owned stack', () => {
  test.skip(
    !process.env[FAULT_DATABASE],
    `NOT RUN: unset ${FAULT_DATABASE} (a second disposable PostgreSQL)`,
  );
  let fault: FaultStack;
  let started: FaultStack | undefined;
  test.beforeAll(async () => {
    test.setTimeout(240_000);
    fault = await startFaultStack();
    started = fault;
  });
  test.afterAll(async () => {
    await started?.stop();
  });

  test('API SIGKILL between the start commit and its acknowledgement', async ({
    browser,
    egress,
  }) => {
    const { page, close } = await player(browser, fault, egress);
    let receipt = '';
    await page.route('**/api/stories', async (route) => {
      if (route.request().method() !== 'POST') {
        return route.fallback();
      }
      const response = await route.fetch();
      receipt = await response.text();
      await fault.stack.kill('api', 'SIGKILL');
      await route.abort('connectionreset');
    });
    await writePrompt(page);
    const sent = page.waitForRequest((request) => request.method() === 'POST');
    await startButton(page).click();
    const put = await sent;
    await expect(
      page.getByText('We do not know yet whether your last story started'),
    ).toBeVisible();

    await fault.stack.restart('api');
    await page.reload();
    await page.getByRole('link', { name: 'Check status' }).click();
    await expect(openLink(page)).toBeVisible();
    // The same client key is answered with the start already made, never a second story.
    const replay = await page.request.post(put.url(), {
      headers: await put.allHeaders(),
      data: put.postData() ?? '',
    });
    expect(await replay.json()).toEqual(JSON.parse(receipt));
    await page.goto('/stories');
    await expect(
      page.getByRole('heading', { name: 'Untitled story' }),
    ).toHaveCount(1);
    expect(modelCalls(fault.stack.modelLog)).toBe(0);
    await close();
  });

  test('Redis stop and start and an API restart keep the story and resume the stream', async ({
    browser,
    egress,
  }) => {
    const { page, close } = await player(browser, fault, egress);
    await writePrompt(page);
    await startAndOpen(page);
    const passage = page.getByRole('heading', {
      level: 2,
      name: OPENING_TITLE,
    });
    await expect(passage).toBeVisible();
    const lost = page.getByText('Live updates are unavailable.');

    await fault.stopRedis();
    await page.reload();
    await expect(passage).toBeVisible();
    await fault.startRedis();

    await fault.stack.kill('api', 'SIGTERM');
    await expect(lost).toBeVisible();
    await expect(passage).toBeVisible();
    await fault.stack.restart('api');
    await expect(lost).toBeHidden({ timeout: 30_000 });
    expect(modelCalls(fault.stack.modelLog)).toBe(0);
    await close();
  });
});

// Usage-row readbacks of the cases above are not authored: a scripted launch books nothing.
test.fixme(`${FUNDING} case 1: Worker SIGKILL during a send fails the attempt without resend; SIGTERM drains and publishes once`, () => {
  void 0;
});
test.fixme(`${FUNDING} case 2: a restarted Worker resumes the open Run`, () => {
  void 0;
});
test.fixme(`${FUNDING} case 3: start reconciliation admits once after the API kill`, () => {
  void 0;
});
test.fixme(`${FUNDING} case 4: terminated runtime connections during publication replay to one publication`, () => {
  void 0;
});
test.fixme(`${FUNDING} case 5: progress continues by polling and dispatch is unchanged`, () => {
  void 0;
});
test.fixme(`${FUNDING} [BLOCKED: no erasure command reachable from the stack] case 6: story erasure during a send`, () => {
  void 0;
});
test.fixme(`${FUNDING} [BLOCKED: no story membership revoke producer] case 7: revoke during a send`, () => {
  void 0;
});
test.fixme(`${FUNDING} case 8: a new build takes new Runs while an attempt runs`, () => {
  void 0;
});
