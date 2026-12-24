// Each page as the host composes it with real data: usable at 320 px and at 200 % zoom, by keyboard,
// without a barrier, its headings and landmarks included. A single component is checked in its Storybook.
import type { Page } from '@playwright/test';
import { Control } from '../fixtures/control';
import { type Go, openPage } from '../fixtures/go';
import type { Person } from '../fixtures/people';
import { expect, test } from '../fixtures/test';
import {
  readBarriers,
  readOverflow,
  readTabFaults,
} from '../support/page-checks';

const WINDOWS = {
  '320 px': { width: 320, height: 720 },
  // The CSS viewport of a 1280x720 window.
  '200 % zoom': { width: 640, height: 360 },
} as const;

const PASSAGES = '**/api/stories/*/passages*';

async function openLoadingJournal(go: Go, page: Page) {
  const { story } = await go.toStory();
  await page.route(PASSAGES, () => undefined);
  await openPage(page, `/stories/${story.storyId}/history`);
  await expect(
    page.getByRole('status', { name: 'Loading the journal' }),
  ).toBeVisible();
}

async function openFailedJournal(go: Go, page: Page) {
  const { story } = await go.toStory();
  await page.route(PASSAGES, (route) => route.fulfill({ status: 503 }));
  await page.clock.install();
  await openPage(page, `/stories/${story.storyId}/history`);
  const failure = page.getByText('The journal is unavailable right now.');
  // The page tries again by itself before it gives up; the clock passes those pauses.
  await expect(async () => {
    await page.clock.fastForward(5_000);
    await expect(failure).toBeVisible({ timeout: 100 });
  }).toPass({ intervals: [50] });
}

const PAGES: Record<string, (go: Go, page: Page) => Promise<unknown>> = {
  Home: async (go, page) => {
    await go.toHome();
    await expect(page.getByText('No stories yet')).toBeVisible();
  },
  'My stories': async (go, page) => {
    await go.toStory();
    await go.toMyStories();
    await expect(
      page.getByRole('heading', { name: 'Untitled story' }),
    ).toBeVisible();
  },
  'New story': (go) => go.toNewStory(),
  'Choosing a storyteller': async (go, page) => {
    await go.toNewStory();
    await page.getByRole('button', { name: 'Choose a storyteller' }).click();
    // Open once it has taken the focus.
    await expect(
      page.getByRole('dialog').getByRole('button').first(),
    ).toBeFocused();
  },
  'A started story': (go) => go.toStartedStory(),
  Now: (go) => go.toStory(),
  Journal: (go) => go.toJournal({ passages: 2 }),
  'The Journal while it is read': openLoadingJournal,
  'The Journal when it cannot be read': openFailedJournal,
  'A past passage': async (go, page) => {
    const { story } = await go.toStory();
    await openPage(page, `/stories/${story.storyId}/history/1`);
    await expect(page.getByRole('article')).toBeVisible();
  },
  'Archive document': async (go, page) => {
    const archive = await go.toArchive();
    await archive.documents.first().click();
    await expect(
      page.getByRole('region', { name: 'Version history' }),
    ).toBeVisible();
  },
  Account: (go) => go.toAccountSettings(),
  Membership: (go) => go.toMembership(),
  'Sign in': async (_go, page) => {
    await page.context().clearCookies();
    await openPage(page, '/sign-in');
  },
};

/** The rules a page still breaks, each with the package that must correct its screen. */
const OWED: Record<string, readonly string[]> = {
  // design-system: a Table wider than its place scrolls, and no key reaches that place.
  'an account': ['scrollable-region-focusable'],
};

const CONTROL_PAGES: Record<
  string,
  (control: Control, reader: Person) => Promise<unknown>
> = {
  'the list of accounts': (control) => control.toAccounts(),
  'an account': (control, reader) => control.toAccount(reader),
};

/** Everything that keeps a person from using the page as it is now. */
const readFaults = async (page: Page, name: string) => ({
  sidewaysScroll: await readOverflow(page),
  barriers: await readBarriers(page, OWED[name] ?? []),
  tabFaults: await readTabFaults(page),
});
const NONE = { sidewaysScroll: 0, barriers: [], tabFaults: [] };

for (const [name, open] of Object.entries(PAGES)) {
  for (const [size, viewport] of Object.entries(WINDOWS)) {
    test(`${name} is usable at ${size}`, async ({ page, go }) => {
      await page.setViewportSize(viewport);
      await open(go, page);
      expect(await readFaults(page, name)).toEqual(NONE);
    });
  }
}

for (const [name, open] of Object.entries(CONTROL_PAGES)) {
  for (const [size, viewport] of Object.entries(WINDOWS)) {
    test(`Control, ${name}, is usable at ${size}`, async ({
      openBrowser,
      sessions,
      reader,
    }) => {
      const { context, page } = await openBrowser();
      await sessions.signInOperator(context);
      await page.setViewportSize(viewport);
      await open(new Control(page), reader);
      expect(await readFaults(page, name)).toEqual(NONE);
    });
  }
}
