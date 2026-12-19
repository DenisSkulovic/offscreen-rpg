import { z } from 'zod';
import { microusdSchema } from './shapes.js';

/*
 * Browser-safe response shapes of the passage list, the Library reads and the development
 * inspection read. They mirror the read methods' results; the web packages parse with them.
 */

const contentSchema = z.enum(['present', 'erased', 'corrupt']);

export const passageSummaryPageSchema = z.strictObject({
  items: z.array(
    z.strictObject({
      number: z.number().int().positive(),
      title: z.string().optional(),
      preview: z.string(),
      publishedAt: z.string(),
    }),
  ),
  next: z.string().optional(),
});
export type PassageSummaryPage = z.infer<typeof passageSummaryPageSchema>;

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

export const inspectionStepsSchema = z.array(
  z.strictObject({
    stepId: z.string(),
    attempts: z.array(
      z.strictObject({
        attemptId: z.string(),
        state: z.string(),
        calls: z.array(
          z.strictObject({
            input: z.string(),
            output: z.string().nullable(),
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
      }),
    ),
  }),
);
export type InspectionSteps = z.infer<typeof inspectionStepsSchema>;
