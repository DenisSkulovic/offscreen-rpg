// Each page as the host composes it with real data: usable at 320 px and at 200 % zoom, by keyboard,
// without a serious barrier. A single component is checked in its Storybook.
import type { Page } from '@playwright/test';
import type { Go } from '../fixtures/go';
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

const PAGES: Record<string, (go: Go, page: Page) => Promise<unknown>> = {
  Home: (go) => go.toHome(),
  'My stories': async (go) => {
    await go.toStory();
    await go.toMyStories();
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
  Now: (go) => go.toStory(),
  Journal: (go) => go.toJournal({ passages: 2 }),
  'Archive document': async (go, page) => {
    const archive = await go.toArchive();
    await archive.documents.first().click();
    await expect(
      page.getByRole('region', { name: 'Version history' }),
    ).toBeVisible();
  },
  Account: (go) => go.toAccountSettings(),
  Membership: (go) => go.toMembership(),
};

for (const [name, open] of Object.entries(PAGES)) {
  for (const [size, viewport] of Object.entries(WINDOWS)) {
    test(`${name} is usable at ${size}`, async ({ page, go }) => {
      await page.setViewportSize(viewport);
      await open(go, page);
      expect.soft(await readOverflow(page), 'sideways scroll').toBe(0);
      expect.soft(await readBarriers(page)).toEqual([]);
      expect.soft(await readTabFaults(page)).toEqual([]);
    });
  }
}
