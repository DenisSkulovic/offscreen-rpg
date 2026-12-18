import { profilePinSchema } from '@offscreen/storyteller';
import { z } from 'zod';
import {
  CREATIVE_SETTINGS_LIMITS,
  creativeSettingsInputSchema,
  INVENTION_PRESETS,
  inventionSchema,
  STORY_LIMITS,
} from '../schemas.js';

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

/**
 * The profile as the caller chose it: a named exact revision, `default`, or `recommended`
 * (only with a prepared origin, which names the release; otherwise not-available).
 */
const profileChoiceSchema = z.union([
  z.literal('default'),
  z.literal('recommended'),
  profilePinSchema,
]);

export const createStorySchema = z.strictObject({
  operationId: keySchema,
  title: titleSchema,
  profile: profileChoiceSchema,
  direction: directionSchema,
  references: referenceIdsSchema,
  /** Absent only for a prepared origin, whose own recommended settings apply. */
  creativeSettings: creativeSettingsInputSchema.optional(),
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

const originPinSchema = z.strictObject({
  key: z.string().regex(/^[a-z0-9-]{1,64}$/),
  version: z.int().min(1).max(2_147_483_647),
  digest: z.string().regex(/^[0-9a-f]{64}$/),
});
/**
 * Where a story comes from. Supplied by the server after release verification, never part of a
 * client body. An unknown lock parses here so that settings validation can refuse it by name.
 */
export const creationOriginSchema = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('template'), pin: originPinSchema }),
  z.strictObject({
    kind: z.literal('prepared'),
    pin: originPinSchema,
    /** The built-in profile release the experience recommends; `recommended` resolves it. */
    recommendedProfile: z
      .strictObject({
        key: z.string().regex(/^[a-z0-9-]{1,64}$/),
        sourceSequence: z.int().min(1).max(2_147_483_647),
        digest: z.string().regex(/^[0-9a-f]{64}$/),
      })
      .optional(),
    /** The release's own preset; with `releaseInvention` it is the default when the caller names no settings. */
    releasePreset: z.enum(INVENTION_PRESETS),
    inventionCeiling: inventionSchema,
    releaseInvention: inventionSchema,
    locks: z
      .array(z.string().regex(/^[\x20-\x7e]{1,64}$/))
      .max(CREATIVE_SETTINGS_LIMITS.locks)
      .refine((locks) => new Set(locks).size === locks.length),
  }),
]);
export type CreationOrigin = z.infer<typeof creationOriginSchema>;
export type OriginPin = z.infer<typeof originPinSchema>;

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
