import { profilePinSchema } from '@offscreen/storyteller';
import { z } from 'zod';

export const STORY_LIMITS = {
  /** Operation bound in UTF-16 code units; the table bounds code points (stricter here, never looser). */
  directionUnits: 24000,
  titleCodePoints: 200,
  keyChars: 128,
  maxReferences: 4,
} as const;

const LONE_SURROGATE = /\p{Cs}/u;
const wellFormedScalar = (value: string): boolean =>
  !LONE_SURROGATE.test(value);
const wellFormed = (value: string): boolean =>
  wellFormedScalar(value) && !value.includes('\0');

export const keySchema = z
  .string()
  .min(1)
  .max(STORY_LIMITS.keyChars)
  .refine(wellFormed, { message: 'key must be well formed, without NUL' });

export const titleSchema = z.string().refine(
  (title) => {
    const length = [...title].length;
    return (
      length >= 1 && length <= STORY_LIMITS.titleCodePoints && wellFormed(title)
    );
  },
  { message: 'title must be 1..200 characters, well formed, without NUL' },
);

export const directionSchema = z
  .string()
  .refine(
    (value) =>
      value.length <= STORY_LIMITS.directionUnits && wellFormedScalar(value),
    {
      message:
        'direction must be at most 24000 UTF-16 units of well-formed scalar text',
    },
  );

/** The client names an exact edition only; alias and adoption state are server-derived. */
export const referenceSchema = z.strictObject({
  collectionId: z.uuid(),
  edition: z.int().min(0).max(2_147_483_647),
});
export type ReferenceInput = z.infer<typeof referenceSchema>;

export const referencesSchema = z
  .array(referenceSchema)
  .max(STORY_LIMITS.maxReferences)
  .refine(
    (refs) => new Set(refs.map((r) => r.collectionId)).size === refs.length,
    { message: 'a collection may be referenced once' },
  );

export const createStorySchema = z.strictObject({
  operationId: keySchema,
  title: titleSchema,
  profilePin: profilePinSchema,
  direction: directionSchema,
  references: referencesSchema,
});

export const saveConfigurationSchema = z.strictObject({
  storyId: z.uuid(),
  expectedRevision: z.int().min(1).max(2_147_483_647),
  key: keySchema,
  profilePin: profilePinSchema.optional(),
  direction: directionSchema,
  references: referencesSchema,
});

export const actorSchema = z.strictObject({
  userId: z
    .string()
    .min(1)
    .max(256)
    .refine(wellFormed, { message: 'userId must be well formed, without NUL' }),
});

export function issuesOf(error: z.ZodError): string[] {
  return error.issues.map((i) => `${i.path.join('.')}: ${i.message}`);
}
