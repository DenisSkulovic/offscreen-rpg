import {
  creativeSettingsInputSchema,
  STORY_LIMITS,
} from '@offscreen/stories/schemas';
import { profilePinSchema } from '@offscreen/storyteller/schemas';
import { z } from 'zod';

export const executionModeSchema = z.enum(['live', 'scripted']);
export type ExecutionMode = z.infer<typeof executionModeSchema>;

/* The launch selection of FSX §4. The quote and launch composers parse with these. */

const premise = z
  .string()
  .refine((value) => value.length <= STORY_LIMITS.directionUnits, {
    message: 'premise_too_long',
  })
  .refine((value) => value.trim().length > 0 && !/\p{Cs}/u.test(value));

export const starterPinSchema = z.strictObject({
  key: z.string().regex(/^[a-z0-9-]{1,64}$/),
  version: z.int().min(1).max(2_147_483_647),
  digest: z.string().regex(/^[0-9a-f]{64}$/),
});

const references = z
  .array(
    z.strictObject({
      collectionId: z.uuid(),
      edition: z.int().min(0).max(2_147_483_647),
    }),
  )
  .max(STORY_LIMITS.maxReferences, { message: 'too_many_references' })
  .refine(
    (refs) => new Set(refs.map((r) => r.collectionId)).size === refs.length,
  );

/** A custom world states its ceiling; a prepared release fixes its own. */
export const customSettings = creativeSettingsInputSchema.required({
  inventionCeiling: true,
});
export const preparedSettings = creativeSettingsInputSchema.omit({
  inventionCeiling: true,
});

const customFields = {
  kind: z.literal('custom'),
  premise,
  templatePin: starterPinSchema.optional(),
};

/** What a client asks to be quoted; omitted values take the server default once. */
export const launchSelectionSchema = z.discriminatedUnion('kind', [
  z.strictObject({
    ...customFields,
    profilePin: profilePinSchema.optional(),
    references: references.default([]),
    creativeSettings: customSettings.optional(),
    executionMode: executionModeSchema.optional(),
    inspect: z.boolean().default(false),
  }),
  z.strictObject({
    kind: z.literal('prepared'),
    experiencePin: starterPinSchema,
    supportedCustomization: z
      .strictObject({
        profilePin: profilePinSchema.optional(),
        references: references.optional(),
        creativeSettings: preparedSettings.optional(),
      })
      .optional(),
    executionMode: executionModeSchema.optional(),
    inspect: z.boolean().default(false),
  }),
]);
export type LaunchSelection = z.input<typeof launchSelectionSchema>;

/** The pinned selection of a quote: what the launch command submits back. */
export const effectiveSelectionSchema = z.discriminatedUnion('kind', [
  z.strictObject({
    ...customFields,
    profilePin: profilePinSchema,
    references,
    creativeSettings: customSettings,
    /** Present on new launches; legacy replay may omit it when receipts predate the field. */
    executionMode: executionModeSchema.optional(),
    inspect: z.boolean(),
  }),
  z.strictObject({
    kind: z.literal('prepared'),
    experiencePin: starterPinSchema,
    supportedCustomization: z.strictObject({
      profilePin: profilePinSchema,
      references,
      creativeSettings: preparedSettings,
    }),
    executionMode: executionModeSchema.optional(),
    inspect: z.boolean(),
  }),
]);
export type EffectiveSelection = z.infer<typeof effectiveSelectionSchema>;

/** Body of `POST /stories/launch-quotes`. */
export const launchQuoteRequestSchema = launchSelectionSchema;
