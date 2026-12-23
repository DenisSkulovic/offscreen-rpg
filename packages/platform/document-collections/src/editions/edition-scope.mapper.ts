import { and, eq, gt, isNull, lt, or } from 'drizzle-orm';
import { collectionDocumentVersion } from '../db/tables.js';
import type { EditionRef } from './edition.types.js';

/** Rows whose half-open interval contains the edition; stable under later closes. */
export const liveAt = (ref: EditionRef) =>
  and(
    eq(collectionDocumentVersion.collectionId, ref.collectionId),
    lt(collectionDocumentVersion.fromEdition, ref.edition + 1),
    or(
      isNull(collectionDocumentVersion.toEdition),
      gt(collectionDocumentVersion.toEdition, ref.edition),
    ),
  );
