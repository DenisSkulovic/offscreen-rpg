// Screen: the documents of a story's library (Archive).
import type { Page } from '@playwright/test';

export const archiveScreen = (page: Page) => ({
  documents: page
    .getByRole('navigation', { name: 'Documents' })
    .getByRole('link'),
  document: page.getByRole('region', { name: 'Document', exact: true }),
  list: page.getByRole('navigation', { name: 'Documents' }),
  // The open document's path, the only other heading of its level.
  heading: page
    .getByRole('heading', { level: 2 })
    .filter({ hasNotText: /^(Documents|Version history)$/ }),
  back: page.getByRole('link', { name: 'Back to the documents' }),
});
