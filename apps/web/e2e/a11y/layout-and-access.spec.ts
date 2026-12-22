// W6-11 T03 case 5. NOT RUN. `@narrow` cases run at 320 px; the zoom case uses the CSS viewport of a
// 1280x720 window at 200 %. The axe result of every state is attached to the test.
import AxeBuilder from '@axe-core/playwright';
import type { Page, TestInfo } from '@playwright/test';
import {
  openLink,
  startButton,
  FUNDING,
  DOCUMENTS_PREMISE,
  OPENING_TITLE,
  writePrompt,
  startAndOpen,
} from '../fixtures/first-story';
import { fundUser } from '../support/funding';
import { expect, test } from '../fixtures/test';

async function expectAccessible(
  page: Page,
  info: TestInfo,
  state: string,
): Promise<void> {
  const { violations } = await new AxeBuilder({ page }).analyze();
  await info.attach(`axe-${state}.json`, {
    body: JSON.stringify(violations, null, 2),
    contentType: 'application/json',
  });
  expect
    .soft(
      violations
        .filter((v) => v.impact === 'serious' || v.impact === 'critical')
        .map((v) => `${state}: ${v.id}`),
    )
    .toEqual([]);
}

async function expectNoSidewaysScroll(page: Page, state: string) {
  expect
    .soft(
      await page.evaluate(
        () =>
          document.documentElement.scrollWidth -
          document.documentElement.clientWidth,
      ),
      `${state}: horizontal overflow`,
    )
    .toBeLessThanOrEqual(0);
}

/** Every enabled control is reached by Tab exactly once; a radio group is one stop. */
async function expectKeyboardOnce(page: Page, state: string) {
  await page.evaluate(() => {
    if (document.activeElement instanceof HTMLElement) {
      document.activeElement.blur();
    }
  });
  const expected = await page.evaluate(() => {
    const groups = new Set<string>();
    const controls = [
      ...document.querySelectorAll<HTMLElement>(
        'a[href], button, input, select, textarea, [tabindex="0"]',
      ),
    ].filter((element) => {
      // A tabindex of -1 takes an element out of the Tab order: the hidden form inputs that
      // Base UI keeps beside its custom controls are no control a person operates.
      if (
        element.matches(':disabled, [tabindex="-1"]') ||
        !element.checkVisibility()
      ) {
        return false;
      }
      if (element instanceof HTMLInputElement && element.type === 'radio') {
        const checked = document.querySelector(
          `input[name="${element.name}"]:checked`,
        );
        if (checked && checked !== element) {
          return false;
        }
        if (groups.has(element.name)) {
          return false;
        }
        groups.add(element.name);
      }
      return true;
    });
    controls.forEach((element, index) => {
      element.dataset.e2eTab = String(index);
    });
    return controls.map((_, index) => String(index));
  });
  const reached: string[] = [];
  // `blur` keeps the sequential navigation start point, so the walk may begin mid-page and pass
  // through the document once when it wraps: allow for that stop, which is no control.
  for (
    let step = 0;
    step < expected.length + 2 && reached.length < expected.length;
    step += 1
  ) {
    await page.keyboard.press('Tab');
    const stop = await page.evaluate(
      () =>
        (document.activeElement instanceof HTMLElement
          ? document.activeElement.dataset.e2eTab
          : undefined) ?? 'none',
    );
    if (stop !== 'none') {
      reached.push(stop);
    }
  }
  expect
    .soft([...reached].sort(), `${state}: tab stops`)
    .toEqual([...expected].sort());
}

async function check(page: Page, info: TestInfo, state: string) {
  await expectAccessible(page, info, state);
  await expectNoSidewaysScroll(page, state);
  await expectKeyboardOnce(page, state);
}

async function walk(page: Page, info: TestInfo) {
  await page.goto('/home');
  await expect(page.getByText('No stories yet')).toBeVisible();
  await check(page, info, 'home-empty');

  await writePrompt(page, DOCUMENTS_PREMISE);
  await check(page, info, 'new-story-quoted');
  await startButton(page).click();
  // The status is read at backing-off intervals (STW-26), so the link may appear one read later.
  await expect(openLink(page)).toBeVisible({ timeout: 30_000 });
  await check(page, info, 'start-ready');

  await openLink(page).click();
  await expect(
    page.getByRole('heading', { level: 2, name: OPENING_TITLE }),
  ).toBeVisible();
  await expect(page.getByRole('link', { name: 'Archive' })).toBeVisible();
  await check(page, info, 'now');
  const story = new URL(page.url()).pathname;

  await page.goto(`${story}/history`);
  await expect(
    page.getByRole('heading', { level: 2, name: OPENING_TITLE }),
  ).toBeVisible();
  await check(page, info, 'journal');

  await page.goto(`${story}/archive`);
  const documents = page.getByRole('navigation', { name: 'Documents' });
  await documents.getByRole('link').first().click();
  await expect(
    page.getByRole('region', { name: 'Version history' }),
  ).toBeVisible();
  await check(page, info, 'archive-document');

  await page.goto('/stories');
  await expect(
    page.getByRole('heading', { name: 'Untitled story' }),
  ).toBeVisible();
  await check(page, info, 'my-stories');
}

test('@narrow every story page is usable at 320 px', async ({
  page,
  sessions,
  stack,
}, info) => {
  const user = await sessions.signIn(page);
  await fundUser(stack.funding, user.userId);
  await walk(page, info);
});

test('every story page is usable at 200 % zoom', async ({
  page,
  sessions,
  stack,
}, info) => {
  const user = await sessions.signIn(page);
  await fundUser(stack.funding, user.userId);
  await page.setViewportSize({ width: 640, height: 360 });
  await walk(page, info);
});

test('loading and error are distinct from empty', async ({
  page,
  sessions,
  stack,
}, info) => {
  const user = await sessions.signIn(page);
  await fundUser(stack.funding, user.userId);
  await writePrompt(page);
  await startAndOpen(page);
  await page.getByRole('link', { name: 'Journal' }).click();
  await expect(page).toHaveURL(/\/history$/);
  const journal = page.url();

  // The journal reads from the browser, so its states can be held and faulted.
  let release = () => {
    void 0;
  };
  const held = new Promise<void>((resolve) => (release = resolve));
  let fail = false;
  await page.route('**/api/stories/*/passages*', async (route) => {
    if (fail) {
      return route.fulfill({ status: 503, body: '{}' });
    }
    await held;
    return route.fallback();
  });
  await page.goto(journal);
  await expect(
    page.getByRole('status', { name: 'Loading the journal' }),
  ).toBeVisible();
  await expect(page.getByText('There are no passages yet.')).toHaveCount(0);
  await expectAccessible(page, info, 'journal-loading');
  release();
  await expect(
    page.getByRole('heading', { level: 2, name: OPENING_TITLE }),
  ).toBeVisible();

  fail = true;
  await page.reload();
  await expect(
    page.getByText('The journal is unavailable right now.'),
  ).toBeVisible({ timeout: 20_000 });
  await expect(page.getByText('There are no passages yet.')).toHaveCount(0);
  await expectAccessible(page, info, 'journal-error');
});

test.fixme(`${FUNDING} held and failed states are distinct and accessible`, () => {
  void 0;
});
test.fixme(`${FUNDING} a new passage does not scroll the page and focus moves only on "Read new passage"`, () => {
  void 0;
});
