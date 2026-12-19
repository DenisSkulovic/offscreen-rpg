import {
  INVENTION_DOMAINS,
  INVENTION_LEVELS,
  INVENTION_PRESETS,
  inventionSchema,
} from '@offscreen/stories/schemas';
import {
  profilePinSchema,
  writerFacingSettingsSchema,
} from '@offscreen/storyteller/schemas';
import { z } from 'zod';

/* What the launch form offers: the catalogue reads of FSX §4. */

/** `200` of `GET /storyteller/profiles?selectable=true`. */
export const catalogueProfilesSchema = z.strictObject({
  default: profilePinSchema.nullable(),
  items: z.array(
    z.strictObject({
      profileId: z.uuid(),
      headRevisionId: z.uuid(),
      headRevision: z.int().min(1),
      kind: z.string(),
      builtinKey: z.string().nullable(),
      name: z.string(),
      description: z.string().nullable(),
      presentation: z.record(z.string(), z.string()),
      creativeDefaults: writerFacingSettingsSchema.nullable(),
    }),
  ),
  nextCursor: z.string().optional(),
});
export type CatalogueProfiles = z.infer<typeof catalogueProfilesSchema>;

/** `200` of `GET /creative-settings/options`. */
export const creativeOptionsSchema = z.strictObject({
  presets: z.array(z.enum(INVENTION_PRESETS)),
  domains: z.array(z.enum(INVENTION_DOMAINS)),
  levels: z.array(z.enum(INVENTION_LEVELS)),
  limits: z.record(
    z.string(),
    z.union([z.number(), z.record(z.string(), z.number())]),
  ),
});

const starterSummary = {
  key: z.string(),
  version: z.int(),
  digest: z.string(),
  title: z.string(),
  summary: z.string(),
};

/** `200` of `GET /starter/templates`. */
export const catalogueTemplatesSchema = z.strictObject({
  items: z.array(
    z.strictObject({ ...starterSummary, text: z.string().optional() }),
  ),
});
export type CatalogueTemplates = z.infer<typeof catalogueTemplatesSchema>;

/** `200` of `GET /starter/experiences`. */
export const catalogueExperiencesSchema = z.strictObject({
  items: z.array(
    z.strictObject({
      ...starterSummary,
      adjustments: z.array(z.string()),
      recommendedInvention: inventionSchema,
      inventionMaximum: inventionSchema,
      locks: z.array(z.string()),
      inventionPreset: z.enum(INVENTION_PRESETS),
    }),
  ),
});
export type CatalogueExperiences = z.infer<typeof catalogueExperiencesSchema>;
