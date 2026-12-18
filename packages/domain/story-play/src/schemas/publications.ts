import { z } from 'zod';

/** A Journal page carries whole passages, so it stays small. */
export const PUBLICATIONS_PAGE_MAX = 20;

/** `?cursor=&limit=` of `/stories/:storyId/publications`; the cursor is opaque. */
export const publicationsQuerySchema = z.strictObject({
  cursor: z.string().min(1).max(256).optional(),
  limit: z.coerce.number().int().min(1).max(PUBLICATIONS_PAGE_MAX).optional(),
});
export type PublicationsQuery = z.infer<typeof publicationsQuerySchema>;

/** The `:sequence` path parameter. */
export const publicationSequenceSchema = z.coerce
  .number()
  .int()
  .min(1)
  .max(2_147_483_647);

/** One committed passage (FSX §4 "Read DTOs"). `ordinal` is the index a decision names. */
export const publicationSchema = z.strictObject({
  id: z.uuid(),
  sequence: z.int().min(1),
  passageOrdinal: z.int().min(1),
  paragraphs: z.array(
    z.strictObject({ id: z.string().min(1), text: z.string().min(1) }),
  ),
  offeredIntentions: z
    .array(
      z.strictObject({ ordinal: z.int().min(0), label: z.string().min(1) }),
    )
    .min(1)
    .max(4),
});
export type Publication = z.infer<typeof publicationSchema>;

/** Newest first. */
export const publicationPageSchema = z.strictObject({
  publications: z.array(publicationSchema).max(PUBLICATIONS_PAGE_MAX),
  nextCursor: z.string().optional(),
});
export type PublicationPage = z.infer<typeof publicationPageSchema>;
