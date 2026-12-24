// Screen: the published passages of a story (Journal).
import type { Page } from '@playwright/test';

export const journalScreen = (page: Page) => ({
  /** The entry of one passage, by its number. */
  entry: (number: number) =>
    page.getByRole('listitem').filter({
      has: page.getByRole('link', { name: `Open passage ${String(number)}` }),
    }),
  open: (number: number) =>
    page.getByRole('link', { name: `Open passage ${String(number)}` }),
});
