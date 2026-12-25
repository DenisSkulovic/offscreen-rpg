import { and, eq, gt, isNull, lt, or } from 'drizzle-orm';
import type { SQL } from 'drizzle-orm';
import { collectionDocumentVersion } from '../db/index.js';
import type { EditionRef } from './edition.types.js';

/** Rows whose half-open interval contains the edition; stable under later closes. */
export function liveAt(ref: EditionRef): SQL | undefined {
  return and(
    eq(collectionDocumentVersion.collectionId, ref.collectionId),
    lt(collectionDocumentVersion.fromEdition, ref.edition + 1),
    or(
      isNull(collectionDocumentVersion.toEdition),
      gt(collectionDocumentVersion.toEdition, ref.edition),
    ),
  );
}
