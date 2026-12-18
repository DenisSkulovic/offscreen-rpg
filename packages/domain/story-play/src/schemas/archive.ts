import { z } from 'zod';

/** An archive history page is as small as a Journal page. */
export const ARCHIVE_HISTORY_PAGE_MAX = 20;

const cursor = z.string().min(1).max(4096);
const offset = z.coerce.number().int().min(0);
const edition = z.int().min(1);

// Zod only: this closure stays free of server packages, so the Collections document
// shapes are restated here.
const documentSummary = z.strictObject({
  documentId: z.uuid(),
  versionId: z.uuid(),
  path: z.string(),
  title: z.string(),
  mediaType: z.string(),
  labels: z.array(z.string()),
  utf8Bytes: z.int().min(0),
});

/** `GET /stories/:storyId/archive`. A `cursor` is only valid with its `publicationId`. */
export const archiveQuerySchema = z.strictObject({
  publicationId: z.uuid().lowercase().optional(),
  cursor: cursor.optional(),
  limit: z.coerce.number().int().min(1).max(100).optional(),
});
export type ArchiveQuery = z.infer<typeof archiveQuerySchema>;

export const archivePageSchema = z.strictObject({
  publicationId: z.uuid(),
  edition,
  items: z.array(documentSummary).max(100),
  nextCursor: cursor.optional(),
});
export type ArchivePage = z.infer<typeof archivePageSchema>;

/** `?versionId=&start=&end=`; the version is always named. */
export const archiveDocumentQuerySchema = z.strictObject({
  versionId: z.uuid().lowercase(),
  start: offset.optional(),
  end: offset.optional(),
});
export type ArchiveDocumentQuery = z.infer<typeof archiveDocumentQuerySchema>;

export const archiveDocumentSchema = z.strictObject({
  publicationId: z.uuid(),
  edition,
  documentId: z.uuid(),
  versionId: z.uuid(),
  path: z.string(),
  text: z.string().max(32 * 1024),
  start: z.int().min(0),
  end: z.int().min(0),
  nextStart: z.int().min(0).optional(),
});
export type ArchiveDocument = z.infer<typeof archiveDocumentSchema>;

/** The history cursor is the `nextCursor` of the previous page. */
export const archiveHistoryQuerySchema = z.strictObject({
  cursor: z.coerce.number().int().min(1).max(2_147_483_647).optional(),
  limit: z.coerce
    .number()
    .int()
    .min(1)
    .max(ARCHIVE_HISTORY_PAGE_MAX)
    .optional(),
});
export type ArchiveHistoryQuery = z.infer<typeof archiveHistoryQuerySchema>;

export const archiveHistorySchema = z.strictObject({
  versions: z
    .array(
      z.strictObject({
        versionId: z.uuid(),
        publicationId: z.uuid(),
        fromEdition: edition,
        toEdition: edition.nullable(),
        path: z.string(),
        title: z.string(),
      }),
    )
    .max(ARCHIVE_HISTORY_PAGE_MAX),
  nextCursor: edition.optional(),
});
export type ArchiveHistory = z.infer<typeof archiveHistorySchema>;
