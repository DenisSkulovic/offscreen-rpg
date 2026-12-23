// Browser-safe Storyteller definitions. Zod only: no server module.
import { z } from 'zod';
import { wellFormed } from '../well-formed.rules.js';

/** STO E1 §3 initial bounds; not lifted. Name/description count UTF-16 units. */
export const PROFILE_LIMITS = Object.freeze({
  bodyBytes: 8 * 1024,
  nameUnits: 120,
  descriptionUnits: 512,
  skillsPerRevision: 8,
  requestKeyChars: 128,
  listMax: 50,
  presentationBytes: 1024,
});

/**
 * A profile's body, and a story's storyteller prompt: nonblank, well-formed, at most 8192 UTF-8
 * bytes.
 */
export const profileBodySchema = z
  .string()
  .refine(
    (v) =>
      v.trim().length > 0 &&
      wellFormed(v) &&
      new TextEncoder().encode(v).length <= PROFILE_LIMITS.bodyBytes,
  );

/** The exact profile revision a Story configuration or a mission captures. */
export const profilePinSchema = z.strictObject({
  profileId: z.uuid(),
  revisionId: z.uuid(),
});
export type ProfilePin = z.infer<typeof profilePinSchema>;
