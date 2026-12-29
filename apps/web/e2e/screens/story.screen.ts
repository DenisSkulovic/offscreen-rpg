// Screen: a story's current passage and what can be done from it (Now).
import type { Locator, Page } from '@playwright/test';

export function storyScreen(page: Page) {
  const passage = page.getByRole('article');
  return {
    passage,
    heading: (title: string | RegExp) =>
      passage.getByRole('heading', { name: title }),
    options: page
      .getByRole('list', { name: 'What you can do' })
      .getByRole('button'),
    /** On a story that is set up. */
    writeFirst: page.getByRole('button', { name: 'Write the first passage' }),
    readSetup: page.getByRole('link', { name: 'Read the setup' }),
    prompt: page.getByRole('textbox', { name: 'Story Prompt' }),
    saveChange: page.getByRole('button', { name: 'Save change' }),
    keepSetup: page.getByRole('button', { name: 'Keep this setup' }),
    undoChange: page.getByRole('button', { name: 'Undo my change' }),
    newSetup: page.getByRole('button', { name: 'Write a new setup' }),
    /** After a step that failed. */
    tryAgain: page.getByRole('button', { name: 'Try this step again' }),
    illustrate: page.getByRole('button', { name: 'Illustrate this passage' }),
    illustration: page.getByRole('img', { name: /^Illustration of passage/ }),
    updatesLost: page.getByText('Live updates are unavailable.'),
  };
}

/** The words of a passage as a person reads them, a paragraph at a time, without its heading (SPW-1). */
export const passageText = (passage: Locator) => passage.getByRole('paragraph');

/** What `passageText` shows of a published text. */
export const paragraphsOf = (text: string) => text.split('\n\n');
