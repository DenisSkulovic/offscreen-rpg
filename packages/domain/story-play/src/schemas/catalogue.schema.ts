import { profilePinSchema } from '@offscreen/storyteller/schemas';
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
      instructions: z.string(),
      presentation: z.record(z.string(), z.string()),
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

/** `200` of `GET /starters`. */
export const startersSchema = z.strictObject({
  items: z.array(
    z.strictObject({
      key: z.string(),
      title: z.string(),
      summary: z.string(),
      prompt: z.string(),
      storyteller: z.string().optional(),
      hasSetup: z.boolean(),
    }),
  ),
});
export type Starters = z.infer<typeof startersSchema>;

/** `200` of `GET /starters/:key`. */
export const starterSetupSchema = z.strictObject({
  key: z.string(),
  documents: z.array(z.strictObject({ path: z.string(), text: z.string() })),
  atHand: z.array(z.string()),
});
export type StarterSetup = z.infer<typeof starterSetupSchema>;
