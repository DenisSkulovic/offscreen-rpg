import { z } from 'zod';
import { playerPhaseSchema } from './progress.js';
import { publicationSchema } from './publications.js';
import { operationStateSchema, retryOfferSchema } from './status.js';

/* The Home, story list and story DTOs (FSX §4 "Read DTOs"). */

export const storySummarySchema = z.strictObject({
  storyId: z.uuid(),
  title: z.string().min(1),
  profileName: z.string().nullable(),
  phase: playerPhaseSchema,
  firstPublished: z.boolean(),
  canRead: z.boolean(),
  canPlay: z.boolean(),
});
export type StorySummary = z.infer<typeof storySummarySchema>;

/** `200` of `GET /stories?cursor=&limit=`; the query is the Stories list query. */
export const storyPageSchema = z.strictObject({
  items: z.array(storySummarySchema),
  nextCursor: z.string().optional(),
});
export type StoryPage = z.infer<typeof storyPageSchema>;

export const HOME_LAUNCHES_MAX = 50;

/** A launch without a first passage; its actions come from the launch status read. */
export const homeLaunchSchema = z.strictObject({
  launchId: z.uuid(),
  storyId: z.uuid(),
  title: z.string().min(1),
  phase: playerPhaseSchema,
});
export type HomeLaunch = z.infer<typeof homeLaunchSchema>;

const homeLaunches = {
  launches: z.array(homeLaunchSchema).max(HOME_LAUNCHES_MAX),
  /** More unfinished launches exist than are listed. */
  moreLaunches: z.boolean(),
};

/** `200` of `GET /stories/home`. */
export const homeViewSchema = z.discriminatedUnion('view', [
  z.strictObject({ view: z.literal('begin'), ...homeLaunches }),
  z.strictObject({
    view: z.literal('continue'),
    story: storySummarySchema,
    ...homeLaunches,
  }),
  z.strictObject({ view: z.literal('my-stories'), ...homeLaunches }),
]);
export type HomeView = z.infer<typeof homeViewSchema>;

/** `200` of `GET /stories/:storyId`. */
export const storyViewSchema = z.strictObject({
  storyId: z.uuid(),
  title: z.string().min(1),
  /** An opaque equality token of this view. Never order it or compare it for recency. */
  version: z.string().regex(/^[0-9a-f]{64}$/),
  phase: playerPhaseSchema,
  /** The head passage; null while the story has none. */
  publication: publicationSchema.nullable(),
  /** The reader's own decision, opening start or retry that has not published. */
  activeOperation: z
    .strictObject({
      operationId: z.uuid(),
      admissionId: z.uuid(),
      attemptId: z.uuid(),
      state: operationStateSchema,
      acceptedOptionLabel: z.string().min(1).optional(),
    })
    .nullable(),
  /** Offers from current eligibility; each command checks again. */
  actions: z.strictObject({
    choose: z.strictObject({ expectedPublicationId: z.uuid() }).optional(),
    reviewOpeningCost: z
      .strictObject({ expectedFoundationId: z.uuid() })
      .optional(),
    retry: retryOfferSchema.optional(),
  }),
});
export type StoryView = z.infer<typeof storyViewSchema>;
