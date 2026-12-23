import { MAX_PAGE } from '../../versions/page.rules.js';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** A `beforeEdition` cursor, when given, is a positive edition number. */
export function isHistoryCursor(beforeEdition: number | undefined): boolean {
  return (
    beforeEdition === undefined ||
    (Number.isInteger(beforeEdition) && beforeEdition >= 1)
  );
}

export function clampHistoryLimit(limit: number | undefined): number {
  return Math.min(Math.max(Math.floor(limit ?? MAX_PAGE) || 1, 1), MAX_PAGE);
}

/** A document that is masked, or whose id no document can have, is not read at all. */
export function isReadableDocumentId(
  documentId: string,
  masked: ReadonlySet<string>,
): boolean {
  return UUID.test(documentId) && !masked.has(documentId.toLowerCase());
}
