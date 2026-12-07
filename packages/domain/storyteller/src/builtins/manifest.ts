import { z } from 'zod';
import { SKILL_NAME_PATTERN } from '../skills/publish.js';
import { PROFILE_LIMITS } from '../profiles/schemas.js';
import { writerFacingSettingsSchema } from '../settings/writer-facing.js';

const LONE_SURROGATE = /\p{Cs}/u;
const wellFormed = (value: string) =>
  !LONE_SURROGATE.test(value) && !value.includes('\0');
const hex64 = /^[0-9a-f]{64}$/;

export const BUILTIN_MANIFEST_SCHEMA_ID = 'offscreen.storyteller-builtin.v1' as const;

const manifestSkillSchema = z.strictObject({
  name: z.string().refine((v) => SKILL_NAME_PATTERN.test(v)),
  sourceVersion: z.string().min(1).max(256).refine(wellFormed),
  treeDigest: z.string().regex(hex64),
});

/** Strict on-disk manifest for a built-in profile release. */
export const builtinManifestSchema = z.strictObject({
  key: z.string().refine((v) => SKILL_NAME_PATTERN.test(v)),
  sourceSequence: z.number().int().min(1).max(2_147_483_646),
  name: z
    .string()
    .refine(
      (v) =>
        v.length <= PROFILE_LIMITS.nameUnits &&
        v.trim().length > 0 &&
        wellFormed(v),
    ),
  description: z
    .string()
    .refine(
      (v) => v.length <= PROFILE_LIMITS.descriptionUnits && wellFormed(v),
    ),
  profileFile: z.string().min(1).max(256).refine(wellFormed),
  profileByteLength: z
    .number()
    .int()
    .min(1)
    .max(PROFILE_LIMITS.bodyBytes),
  profileBodySha256: z.string().regex(hex64),
  creativeDefaults: z.preprocess(
    (value) => {
      if (value === undefined) return undefined;
      if (value === null) return null;
      if (
        typeof value === 'object' &&
        value !== null &&
        Object.keys(value as object).length === 0
      )
        return null;
      return value;
    },
    writerFacingSettingsSchema.nullable().default(null),
  ),
  skills: z
    .array(manifestSkillSchema)
    .min(1)
    .max(PROFILE_LIMITS.skillsPerRevision)
    .refine((skills) => new Set(skills.map((s) => s.name)).size === skills.length),
});

export type BuiltinManifest = z.infer<typeof builtinManifestSchema>;