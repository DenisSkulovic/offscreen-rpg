import { z } from 'zod';
import {
  PROFILE_LIMITS,
  profileBodySchema,
} from '../schemas/storyteller.schema.js';
import { wellFormed } from '../well-formed.rules.js';

export const uuidSchema = z.uuid();
export const requestKeySchema = z
  .string()
  .min(1)
  .max(PROFILE_LIMITS.requestKeyChars);

// String `.length` is UTF-16 units (zod's own `.max` counts code points).
// Exact scalar Unicode: no normalization, no truncation.
export const profileNameSchema = z
  .string()
  .refine(
    (v) =>
      v.length <= PROFILE_LIMITS.nameUnits &&
      v.trim().length > 0 &&
      wellFormed(v),
  );

export const profileDescriptionSchema = z
  .string()
  .refine((v) => v.length <= PROFILE_LIMITS.descriptionUnits && wellFormed(v));

export const profileContentSchema = z.strictObject({
  name: profileNameSchema,
  description: profileDescriptionSchema,
  body: profileBodySchema,
  // Inert metadata, at most 1,024 UTF-8 bytes as JSON. Applies to new
  // content; copy and restore append a retained revision without re-parsing.
  presentation: z
    .record(z.string().refine(wellFormed), z.string().refine(wellFormed))
    .refine(
      (map) =>
        Buffer.byteLength(JSON.stringify(map), 'utf8') <=
        PROFILE_LIMITS.presentationBytes,
    )
    .default({}),
  skillVersionIds: z
    .array(uuidSchema)
    .max(PROFILE_LIMITS.skillsPerRevision)
    .refine((ids) => new Set(ids).size === ids.length)
    .default([]),
});

export type ProfileContent = z.infer<typeof profileContentSchema>;

/** The identifiers every mutation of an existing profile validates first. */
export const mutationScopeSchema = z.object({
  profileId: uuidSchema,
  requestKey: requestKeySchema,
});

/** A presentation map as stored; it was validated when written. */
export const storedPresentationSchema = z.record(z.string(), z.string());

/** Every list and history page: an integer from 1 to 50. */
export const pageLimitSchema = z
  .number()
  .int()
  .min(1)
  .max(PROFILE_LIMITS.listMax);

/** Enabling names the exact head the owner saw; disabling needs nothing. */
export const visibilityChangeSchema = z.discriminatedUnion('isPublic', [
  z.strictObject({ isPublic: z.literal(true), expectedRevisionId: uuidSchema }),
  z.strictObject({ isPublic: z.literal(false) }),
]);
