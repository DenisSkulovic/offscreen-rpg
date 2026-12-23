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

/** The profile pin a step's capture names. */
export const pinnedCaptureSchema = z.looseObject({
  profile: z.looseObject({ profileId: z.string(), revisionId: z.string() }),
});
