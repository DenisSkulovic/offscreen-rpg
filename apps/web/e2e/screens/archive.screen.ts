// Screen: the documents of a story's library (Archive).
import type { Page } from '@playwright/test';

export const archiveScreen = (page: Page) => ({
  documents: page
    .getByRole('navigation', { name: 'Documents' })
    .getByRole('link'),
  document: page.getByRole('region', { name: 'Document', exact: true }),
});
