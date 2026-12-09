import { createHash } from 'node:crypto';
import { z } from 'zod';
import { canonicalDigest } from '../canonical.js';
import {
  canonicalCreativeDefaults,
  wellFormed,
  writerFacingSettingsSchema,
} from '../settings/writer-facing.js';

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

/** Nonblank, well-formed, at most 8192 UTF-8 bytes. */
export const profileBodySchema = z
  .string()
  .refine(
    (v) =>
      v.trim().length > 0 &&
      wellFormed(v) &&
      Buffer.byteLength(v, 'utf8') <= PROFILE_LIMITS.bodyBytes,
  );

/** Absent or null is no direction, and so is an empty object. */
export const creativeDefaultsSchema = z.preprocess(
  (value) =>
    typeof value === 'object' &&
    value !== null &&
    Object.keys(value).length === 0
      ? null
      : value,
  writerFacingSettingsSchema.nullable().default(null),
);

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
  creativeDefaults: creativeDefaultsSchema,
});

type ParsedProfileContent = z.infer<typeof profileContentSchema>;

/** Callers may omit `creativeDefaults`; parse supplies null. */
export type ProfileContent = Omit<ParsedProfileContent, 'creativeDefaults'> & {
  creativeDefaults?: ParsedProfileContent['creativeDefaults'];
};

/** Order of selected skills is not meaningful; the digest sorts it. */
export function normalizeContent(content: ProfileContent): ProfileContent {
  return {
    ...content,
    skillVersionIds: [...content.skillVersionIds].sort(),
    creativeDefaults: canonicalCreativeDefaults(
      content.creativeDefaults ?? null,
    ),
  };
}

export const bodySha256 = (body: string): string =>
  createHash('sha256').update(body, 'utf8').digest('hex');

/** Canonical request digest binding the action, its scope and its input. */
export const requestDigest = (
  action: string,
  scope: Record<string, unknown>,
): string => canonicalDigest({ action, ...scope });

/** Standard UUID v5 (RFC 9562) over a fixed namespace, for stable candidate root ids. */
export function uuidV5(namespace: string, name: string): string {
  const ns = Buffer.from(namespace.replace(/-/g, ''), 'hex');
  const hash = createHash('sha1')
    .update(ns)
    .update(name, 'utf8')
    .digest()
    .subarray(0, 16);
  hash[6] = ((hash[6] as number) & 0x0f) | 0x50;
  hash[8] = ((hash[8] as number) & 0x3f) | 0x80;
  const hex = hash.toString('hex');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

/** Fixed, domain-separated namespace for profile root ids. */
export const PROFILE_ROOT_NAMESPACE = '5c1f0a3e-8b7d-5e2a-9c44-3a6d1f2b7e90';
