import { z } from 'zod';
import { SKILL_NAME_PATTERN } from '../skills/publish.js';
import {
  creativeDefaultsSchema,
  PROFILE_LIMITS,
  profileDescriptionSchema,
  profileNameSchema,
} from '../profiles/schemas.js';
import { wellFormed } from '../settings/writer-facing.js';
const hex64 = /^[0-9a-f]{64}$/;

export const BUILTIN_MANIFEST_SCHEMA_ID =
  'offscreen.storyteller-builtin.v1' as const;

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
  creativeDefaults: creativeDefaultsSchema,
  skills: z
    .array(manifestSkillSchema)
    .min(1)
    .max(PROFILE_LIMITS.skillsPerRevision)
    .refine(
      (skills) => new Set(skills.map((s) => s.name)).size === skills.length,
    ),
});

export type BuiltinManifest = z.infer<typeof builtinManifestSchema>;
