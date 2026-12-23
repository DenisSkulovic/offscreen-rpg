import type { DocumentPage, ExactDocument } from './edition.types.js';
import { splitPage } from './page.rules.js';

/** The page without the text digests, for a reader who does not compare texts. */
export function withoutDigests(
  page: DocumentPage<ExactDocument>,
): DocumentPage {
  return {
    ...page,
    documents: page.documents.map(({ digest: _, ...summary }) => summary),
  };
}

/** One keyset page over an edition's documents, from rows fetched with one beyond `size`. */
export function toDocumentPage(
  rows: readonly ExactDocument[],
  size: number,
): DocumentPage<ExactDocument> {
  const { page, continueAfter } = splitPage(rows, size);
  return {
    kind: 'ok',
    documents: page,
    ...(continueAfter === undefined
      ? {}
      : { nextAfterPath: continueAfter.path }),
  };
}
