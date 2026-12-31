import { profilePinSchema } from '@offscreen/storyteller';
import { profileBodySchema } from '@offscreen/storyteller/schemas';
import { z } from 'zod';
import {
  STORY_LIMITS,
  STORY_LIST_LIMITS,
  storyTitleSchema,
} from '../schemas/stories.types.js';
import { wellFormed, wellFormedScalar } from './well-formed.rules.js';

export const keySchema = z
  .string()
  .min(1)
  .max(STORY_LIMITS.keyChars)
  .refine(wellFormed, { error: 'key must be well formed, without NUL' });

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
  profile: profileChoiceSchema,
  direction: directionSchema,
  references: referenceIdsSchema,
  storytellerPrompt: profileBodySchema.optional(),
  /** STY-82: the starter the caller began from; it counts in the fingerprint alone. */
  starter: keySchema.optional(),
  /** STY-81: a Story Prompt prepared ahead, which the request's own may differ from. */
  preparedDirection: directionSchema.optional(),
});

export const saveConfigurationSchema = z.strictObject({
  storyId: z.uuid(),
  expectedRevision: z.int().min(1).max(2_147_483_647),
  key: keySchema,
  profilePin: profilePinSchema.optional(),
  direction: directionSchema,
  references: referencesSchema,
});
export type SaveConfigurationInput = z.infer<typeof saveConfigurationSchema>;

export const changeDirectionSchema = saveConfigurationSchema.pick({
  storyId: true,
  expectedRevision: true,
  direction: true,
});
export type ChangeDirectionInput = z.infer<typeof changeDirectionSchema>;

export const renameSchema = z.strictObject({
  storyId: z.uuid(),
  title: storyTitleSchema,
  replaces: z.string(),
});
export type RenameInput = z.infer<typeof renameSchema>;

export const actorSchema = z.strictObject({
  userId: z
    .string()
    .min(1)
    .max(256)
    .refine(wellFormed, { error: 'userId must be well formed, without NUL' }),
});

/** A page of a member's list; the cursor is opaque. */
export const listStoriesSchema = z.strictObject({
  cursor: z.string().min(1).max(STORY_LIST_LIMITS.cursorChars).optional(),
  limit: z.int().min(1).max(STORY_LIST_LIMITS.maxPage).optional(),
});
