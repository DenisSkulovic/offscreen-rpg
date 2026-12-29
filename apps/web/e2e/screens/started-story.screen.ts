// Screen: a story that was just started, until it can be opened.
import type { Page } from '@playwright/test';

export const startedStoryScreen = (page: Page) => ({
  /** A story that was set up and waits. */
  openSetUp: page.getByRole('link', { name: 'Open the story' }),
  /** A story that has its first passage. */
  open: page.getByRole('link', { name: 'Open', exact: true }),
  retrySetup: page.getByRole('button', { name: 'Retry the setup' }),
});
