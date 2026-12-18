import { z } from 'zod';

/*
 * The status DTOs of launches and commands (FSX §4), exactly as the status reads return them.
 * A launch that is unknown or proven absent is an error response, not one of these.
 */

export const retryOfferSchema = z.strictObject({
  admissionId: z.uuid(),
  expectedAttemptId: z.uuid(),
});
export type RetryOfferDto = z.infer<typeof retryOfferSchema>;

export const launchPhaseSchema = z.enum([
  'queued',
  'initializing',
  'foundation_ready',
  'opening',
  'ready',
  'funding_hold',
  'held',
  'failed_known',
]);

/** `200` of `GET /stories/launches/:launchId`. */
export const launchViewSchema = z.strictObject({
  launchId: z.uuid(),
  storyId: z.uuid(),
  phase: launchPhaseSchema,
  foundationReady: z.boolean(),
  firstPublicationId: z.uuid().nullable(),
  updatedAt: z.iso.datetime(),
  actions: z.strictObject({
    checkStatus: z.boolean(),
    openFirstScene: z.strictObject({ publicationId: z.uuid() }).optional(),
    reviewOpeningCost: z
      .strictObject({ expectedFoundationId: z.uuid() })
      .optional(),
    retry: retryOfferSchema.optional(),
  }),
  safeFailureCode: z.string().min(1).optional(),
});
export type LaunchViewDto = z.infer<typeof launchViewSchema>;

export const operationStateSchema = z.enum([
  'queued',
  'running',
  'published',
  'held',
  'failed_known',
]);

/** `200` of `GET /stories/:storyId/operations/:operationId`. */
export const operationViewSchema = z.strictObject({
  operationId: z.uuid(),
  storyId: z.uuid(),
  kind: z.enum(['decision', 'opening-start', 'retry']),
  admissionId: z.uuid(),
  attemptId: z.uuid(),
  state: operationStateSchema,
  publicationId: z.uuid().nullable(),
  updatedAt: z.iso.datetime(),
  actions: z.strictObject({
    checkStatus: z.boolean(),
    retry: retryOfferSchema.optional(),
  }),
});
export type OperationViewDto = z.infer<typeof operationViewSchema>;
