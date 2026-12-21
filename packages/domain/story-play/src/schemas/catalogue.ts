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
