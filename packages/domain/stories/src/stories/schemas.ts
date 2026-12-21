import { profilePinSchema } from '@offscreen/storyteller';
import { z } from 'zod';
import { creativeSettingsInputSchema, STORY_LIMITS } from '../schemas.js';

const LONE_SURROGATE = /\p{Cs}/u;
const wellFormedScalar = (value: string): boolean =>
  !LONE_SURROGATE.test(value);
const wellFormed = (value: string): boolean =>
  wellFormedScalar(value) && !value.includes('\0');

export const keySchema = z
  .string()
  .min(1)
  .max(STORY_LIMITS.keyChars)
  .refine(wellFormed, { error: 'key must be well formed, without NUL' });

const titleSchema = z.string().refine(
  (title) => {
    const length = Array.from(title).length;
    return (
      length >= 1 && length <= STORY_LIMITS.titleCodePoints && wellFormed(title)
    );
  },
  { error: 'title must be 1..200 characters, well formed, without NUL' },
);

const directionSchema = z
  .string()
  .refine(
    (value) =>
      value.length <= STORY_LIMITS.directionUnits && wellFormedScalar(value),
    {
      error:
        'direction must be at most 24000 UTF-16 units of well-formed scalar text',
    },
  );

/** The client names an exact edition only; alias and adoption state are server-derived. */
const referenceSchema = z.strictObject({
  collectionId: z.uuid(),
  edition: z.int().min(0).max(2_147_483_647),
});
export type ReferenceInput = z.infer<typeof referenceSchema>;

const referencesSchema = z
  .array(referenceSchema)
  .max(STORY_LIMITS.maxReferences)
  .refine(
    (refs) => new Set(refs.map((r) => r.collectionId)).size === refs.length,
    { error: 'a collection may be referenced once' },
  );

/** A creation names its sources by collection; Stories resolves each to its current edition. */
const referenceIdsSchema = z
  .array(z.uuid())
  .max(STORY_LIMITS.maxReferences)
  .refine((ids) => new Set(ids).size === ids.length, {
    error: 'a collection may be referenced once',
  });

/** The profile as the caller chose it: a named exact revision, or `default`. */
const profileChoiceSchema = z.union([z.literal('default'), profilePinSchema]);

export const createStorySchema = z.strictObject({
  operationId: keySchema,
  title: titleSchema,
  profile: profileChoiceSchema,
  direction: directionSchema,
  references: referenceIdsSchema,
  creativeSettings: creativeSettingsInputSchema,
});

export const saveConfigurationSchema = z.strictObject({
  storyId: z.uuid(),
  expectedRevision: z.int().min(1).max(2_147_483_647),
  key: keySchema,
  profilePin: profilePinSchema.optional(),
  direction: directionSchema,
  references: referencesSchema,
  // The ceiling is fixed at creation; supplying one is refused, not dropped.
  creativeSettings: creativeSettingsInputSchema.omit({
    inventionCeiling: true,
  }),
});
export type SaveConfigurationInput = z.infer<typeof saveConfigurationSchema>;

export const actorSchema = z.strictObject({
  userId: z
    .string()
    .min(1)
    .max(256)
    .refine(wellFormed, { error: 'userId must be well formed, without NUL' }),
});

export function issuesOf(error: z.ZodError): string[] {
  return error.issues.map((i) => `${i.path.join('.')}: ${i.message}`);
}
