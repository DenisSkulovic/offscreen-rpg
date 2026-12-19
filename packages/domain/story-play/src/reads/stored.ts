import { z } from 'zod';
import { optionSchema } from '../schemas/shapes.js';

/** What the passage and step rows hold in their jsonb columns, checked where it is read. */
export const optionsSchema = z.array(optionSchema);
export const pathsSchema = z.array(z.string());
export const settingsSchema = z.record(z.string(), z.unknown());
export const captureSchema = z.looseObject({
  profile: z.looseObject({ profileId: z.string(), revision: z.int() }),
  effectiveSettings: settingsSchema,
});

/** The profile pin a step's capture names. */
export const pinnedCaptureSchema = z.looseObject({
  profile: z.looseObject({ profileId: z.string(), revisionId: z.string() }),
});
