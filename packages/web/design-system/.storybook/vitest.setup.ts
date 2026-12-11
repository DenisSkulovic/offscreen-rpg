import * as a11yAddonAnnotations from '@storybook/addon-a11y/preview';
import { setProjectAnnotations } from '@storybook/react-vite';
import { expect, inject } from 'vitest';
import { page } from 'vitest/browser';
import * as projectAnnotations from './preview';

declare module 'vitest' {
  export interface ProvidedContext {
    /** Compare each story with its committed screenshot (pinned container only). */
    visual: boolean;
  }
}

setProjectAnnotations([
  a11yAddonAnnotations,
  projectAnnotations,
  {
    afterEach: async ({ id, globals }) => {
      if (inject('visual')) {
        await document.fonts.ready;
        await expect
          .element(page.elementLocator(document.body))
          .toMatchScreenshot(`${String(globals.scheme)}/${id}`);
      }
    },
  },
]);
