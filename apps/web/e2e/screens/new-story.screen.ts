// Screen: the form that starts a story.
import type { Page } from '@playwright/test';

export const newStoryScreen = (page: Page) => ({
  premise: page.getByRole('textbox', { name: 'What is your story about?' }),
  /** Every end-to-end story is scripted: no model is called. */
  scripted: page.getByRole('checkbox', { name: 'Scripted run (developer)' }),
  begin: page.getByRole('button', { name: 'Begin' }),
});
