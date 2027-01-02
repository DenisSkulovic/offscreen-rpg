import { z } from 'zod';
import { microusdSchema } from './shapes.schema.js';

/*
 * Browser-safe response shapes of the Library reads and the development
 * inspection read. They mirror the read methods' results; the web packages parse with them.
 */

const contentSchema = z.enum(['present', 'erased', 'corrupt']);

export const libraryPageSchema = z.strictObject({
  items: z.array(
    z.strictObject({
      documentId: z.string(),
      path: z.string(),
      versionId: z.string(),
      atHand: z.boolean(),
    }),
  ),
  next: z.string().optional(),
});
export type LibraryPage = z.infer<typeof libraryPageSchema>;

export const libraryDocumentSchema = z.strictObject({
  documentId: z.string(),
  path: z.string(),
  versionId: z.string(),
  text: z.string(),
  content: contentSchema,
});
export type LibraryDocument = z.infer<typeof libraryDocumentSchema>;

export const libraryHistorySchema = z.array(
  z.strictObject({ versionId: z.string(), passage: z.number().int() }),
);
export type LibraryHistory = z.infer<typeof libraryHistorySchema>;

const coverageSchema = z.enum(['recorded', 'not applicable']);
const diffSchema = z
  .array(
    z.strictObject({
      kind: z.enum(['same', 'added', 'removed']),
      line: z.string(),
    }),
  )
  .nullable();

/** SP-488: what a model call was sent with, as identities and setting values; never a text. */
export const sentWithSchema = z.strictObject({
  instructions: z.record(z.string(), z.string()),
  model: z.string(),
  tools: z.array(z.strictObject({ name: z.string(), digest: z.string() })),
  output: z.string().optional(),
  settings: z.record(z.string(), z.unknown()),
});

export const inspectionStepsSchema = z.array(
  z.strictObject({
    stepId: z.string(),
    mode: z.string(),
    configuration: z.strictObject({
      revision: z.number().int(),
      profile: z
        .strictObject({ id: z.string(), revision: z.number().int() })
        .nullable(),
      ownStorytellerPrompt: z.boolean(),
    }),
    passage: z.number().int().nullable(),
    /** SP-448: only of a step that was prepared, which has no attempt. */
    prepared: z
      .strictObject({
        published: z.array(
          z.strictObject({ path: z.string(), version: z.number().int() }),
        ),
      })
      .optional(),
    attempts: z.array(
      z.strictObject({
        attemptId: z.string(),
        state: z.string(),
        failure: z.string().nullable(),
        coverage: z.strictObject({
          calls: coverageSchema,
          toolCalls: coverageSchema,
        }),
        calls: z.array(
          z.strictObject({
            input: z.string(),
            inputContent: contentSchema,
            output: z.string().nullable(),
            outputContent: contentSchema.nullable(),
            /** Null where the call's record keeps nothing of it. */
            sentWith: sentWithSchema.nullable(),
          }),
        ),
        toolCalls: z.array(
          z.strictObject({
            name: z.string(),
            state: z.enum(['applied', 'not_invoked', 'unknown']),
          }),
        ),
        published: z.array(
          z.strictObject({ path: z.string(), version: z.number().int() }),
        ),
        expense: microusdSchema,
      }),
    ),
    workspace: z.array(
      z.strictObject({
        path: z.string(),
        revision: z.number().int(),
        text: z.string(),
        content: contentSchema,
        diff: diffSchema,
      }),
    ),
  }),
);
export type InspectionSteps = z.infer<typeof inspectionStepsSchema>;

export const publishedChangesSchema = z.strictObject({
  items: z.array(
    z.strictObject({
      documentId: z.string(),
      kind: z.enum(['added', 'removed', 'replaced']),
      before: z.string().nullable(),
      after: z.string().nullable(),
    }),
  ),
  next: z.string().optional(),
});
export type PublishedChangesPage = z.infer<typeof publishedChangesSchema>;

/**
 * One frame of the development stream (SP-148, SP-149). The API adds `owner` (the request's
 * owner tag) to `ready` and sends `heartbeat` while idle; a client accepts nothing before `ready`.
 */
export const inspectionFrameSchema = z.discriminatedUnion('type', [
  z.strictObject({
    type: z.literal('ready'),
    owner: z.string(),
    storyId: z.string(),
  }),
  z.strictObject({ type: z.literal('changed') }),
  z.strictObject({ type: z.literal('heartbeat') }),
  z.strictObject({
    type: z.literal('preview'),
    attemptId: z.string(),
    step: z.number().int(),
    from: z.number().int(),
    to: z.number().int(),
    text: z.string(),
  }),
  z.strictObject({ type: z.literal('preview-unavailable') }),
]);
export type InspectionFrame = z.infer<typeof inspectionFrameSchema>;
