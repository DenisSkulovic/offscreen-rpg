import { z } from 'zod';
import { optionSchema } from '../schemas/shapes.schema.js';

/** What the passage and step rows hold in their jsonb columns, checked where it is read. */
export const optionsSchema = z.array(optionSchema);
export const pathsSchema = z.array(z.string());
export const captureSchema = z.looseObject({
  profile: z.looseObject({ profileId: z.string(), revision: z.int() }),
  /** Absent in captures stored before a story could have its own prompt. */
  ownStorytellerPrompt: z.boolean().optional(),
});

export const stepKindSchema = z.enum(['setup', 'opening', 'continuation']);

/** A step's kind where only a step that writes a passage can be: a setup is not written yet. */
export const writtenKindSchema = z.enum(['opening', 'continuation']);

/** The profile pin a step's capture names. */
export const pinnedCaptureSchema = z.looseObject({
  profile: z.looseObject({ profileId: z.string(), revisionId: z.string() }),
});

/** What the step's tools need of its captured configuration. */
export const toolCaptureSchema = z.looseObject({
  libraryId: z.string(),
  profile: z.looseObject({ skillVersionIds: z.array(z.string()) }),
  references: z.array(
    z.looseObject({
      collectionId: z.string(),
      edition: z.int(),
      alias: z.string(),
    }),
  ),
});
