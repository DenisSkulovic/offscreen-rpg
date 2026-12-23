import type { DocumentPage, ExactDocument } from './edition.types.js';

/** The page without the text digests, for a reader who does not compare texts. */
export function withoutDigests(
  page: DocumentPage<ExactDocument>,
): DocumentPage {
  return {
    ...page,
    documents: page.documents.map(({ digest: _, ...summary }) => summary),
  };
}
