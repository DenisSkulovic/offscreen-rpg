// Screen: a story that was just started, until it can be opened.
import type { Page } from '@playwright/test';

export const startedStoryScreen = (page: Page) => ({
  open: page.getByRole('link', { name: 'Open', exact: true }),
  retryOpening: page.getByRole('button', { name: 'Retry the opening' }),
});
