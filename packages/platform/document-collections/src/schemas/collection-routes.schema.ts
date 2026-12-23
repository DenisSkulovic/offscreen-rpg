// Browser-safe request and response shapes of the catalogue and preview routes. Zod only.
import { z } from 'zod';

// These two bounds are UTF-16 units (DC-87, DC-88). Zod's own maximum counts characters: it is what
// the API's OpenAPI page shows.
const titleFilter = z
  .string()
  .max(200)
  .refine((text) => text.length <= 200);
const rangeText = z
  .string()
  .max(32 * 1024)
  .refine((text) => text.length <= 32 * 1024);
const cursor = z.string().min(1).max(4096);
const edition = z.int().min(1).max(2_147_483_647);
const offset = z.coerce.number().int().min(0);

/** The `:edition` path parameter. */
export const editionParamSchema = z.coerce
  .number()
  .int()
  .min(1)
  .max(2_147_483_647);

/** `GET /collections`. */
export const collectionsQuerySchema = z.strictObject({
  usableAsStoryReference: z.literal('true'),
  scope: z.enum(['mine', 'shared', 'public']),
  q: titleFilter.optional(),
  cursor: cursor.optional(),
  limit: z.coerce.number().int().min(1).max(100).optional(),
});
export type CollectionsQuery = z.infer<typeof collectionsQuerySchema>;

export const collectionPageSchema = z.strictObject({
  items: z
    .array(
      z.strictObject({
        collectionId: z.uuid(),
        edition,
        title: z.string(),
        summary: z.string().optional(),
      }),
    )
    .max(100),
  nextCursor: cursor.optional(),
});
export type CollectionPage = z.infer<typeof collectionPageSchema>;

/** `?cursor=&limit=` of a document list. */
export const documentsQuerySchema = z.strictObject({
  cursor: cursor.optional(),
  limit: z.coerce.number().int().min(1).max(100).optional(),
});
export type DocumentsQuery = z.infer<typeof documentsQuerySchema>;

/** `?versionId=&start=&end=` of a body read. */
export const documentRangeQuerySchema = z.strictObject({
  versionId: z.uuid().optional(),
  start: offset.optional(),
  end: offset.optional(),
});
export type DocumentRangeQuery = z.infer<typeof documentRangeQuerySchema>;

export const documentSummarySchema = z.strictObject({
  documentId: z.uuid(),
  versionId: z.uuid(),
  path: z.string(),
  title: z.string(),
  mediaType: z.string(),
  labels: z.array(z.string()),
  utf8Bytes: z.int().min(0),
});
export type DocumentSummaryDto = z.infer<typeof documentSummarySchema>;

export const collectionDocumentPageSchema = z.strictObject({
  collectionId: z.uuid(),
  edition,
  items: z.array(documentSummarySchema).max(100),
  nextCursor: cursor.optional(),
});
export type CollectionDocumentPage = z.infer<
  typeof collectionDocumentPageSchema
>;

/** One bounded range; `end` is exclusive, in UTF-16 units. */
const documentRangeShape = {
  documentId: z.uuid(),
  versionId: z.uuid(),
  path: z.string(),
  text: rangeText,
  start: z.int().min(0),
  end: z.int().min(0),
  nextStart: z.int().min(0).optional(),
};

export const collectionDocumentSchema = z.strictObject({
  collectionId: z.uuid(),
  edition,
  ...documentRangeShape,
});
export type CollectionDocument = z.infer<typeof collectionDocumentSchema>;
