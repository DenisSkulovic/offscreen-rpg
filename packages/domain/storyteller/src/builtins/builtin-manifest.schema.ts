import { z } from 'zod';
import { SKILL_NAME_PATTERN } from '../skills/skill-profile.rules.js';
import {
  profileDescriptionSchema,
  profileNameSchema,
} from '../profiles/profile.schema.js';
import { PROFILE_LIMITS } from '../schemas/storyteller.schema.js';
import { wellFormed } from '../well-formed.rules.js';
const hex64 = /^[0-9a-f]{64}$/;

const manifestSkillSchema = z.strictObject({
  name: z.string().refine((v) => SKILL_NAME_PATTERN.test(v)),
  sourceVersion: z.string().min(1).max(256).refine(wellFormed),
  treeDigest: z.string().regex(hex64),
});

/** Strict on-disk manifest for a built-in profile release. */
export const builtinManifestSchema = z.strictObject({
  key: z.string().refine((v) => SKILL_NAME_PATTERN.test(v)),
  sourceSequence: z.number().int().min(1).max(2_147_483_646),
  name: profileNameSchema,
  description: profileDescriptionSchema,
  profileFile: z.string().min(1).max(256).refine(wellFormed),
  profileByteLength: z.number().int().min(1).max(PROFILE_LIMITS.bodyBytes),
  profileBodySha256: z.string().regex(hex64),
  skills: z
    .array(manifestSkillSchema)
    .max(PROFILE_LIMITS.skillsPerRevision)
    .refine(
      (skills) => new Set(skills.map((s) => s.name)).size === skills.length,
    ),
});

export type BuiltinManifest = z.infer<typeof builtinManifestSchema>;
