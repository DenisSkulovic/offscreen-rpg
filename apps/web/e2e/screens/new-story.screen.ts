// Screen: the form that starts a story.
import type { Page } from '@playwright/test';

/** Views an item of the open window and takes it. */
async function select(page: Page, name: string): Promise<void> {
  const window = page.getByRole('dialog');
  await window.getByRole('button', { name }).click();
  await window.getByRole('button', { name: 'Select' }).click();
}

export const newStoryScreen = (page: Page) => ({
  premise: page.getByRole('textbox', { name: 'What is your story about?' }),
  /** Every end-to-end story is scripted: no model is called. */
  scripted: page.getByRole('checkbox', { name: 'Scripted run (developer)' }),
  begin: page.getByRole('button', { name: 'Begin' }),
  chooseStoryteller: async (name: string) => {
    await page.getByRole('button', { name: 'Choose a storyteller' }).click();
    await select(page, name);
  },
  openStarters: () =>
    page.getByRole('button', { name: 'Pick a starter' }).click(),
  chooseStarter: async (title: string) => {
    await page.getByRole('button', { name: 'Pick a starter' }).click();
    await select(page, title);
  },
});
