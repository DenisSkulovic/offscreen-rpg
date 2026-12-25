import { isUuid } from '../../operations/identifier.rules.js';

/** A `beforeEdition` cursor, when given, is a positive edition number. */
export function isHistoryCursor(beforeEdition: number | undefined): boolean {
  return (
    beforeEdition === undefined ||
    (Number.isInteger(beforeEdition) && beforeEdition >= 1)
  );
}

/** A document that is masked, or whose id no document can have, is not read at all. */
export function isReadableDocumentId(
  documentId: string,
  masked: ReadonlySet<string>,
): boolean {
  return isUuid(documentId) && !masked.has(documentId.toLowerCase());
}
