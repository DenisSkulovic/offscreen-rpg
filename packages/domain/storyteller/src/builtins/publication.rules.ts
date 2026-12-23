import { bodySha256 } from '../profiles/profile-identity.rules.js';
import { normalizeContent } from '../profiles/content.rules.js';
import {
  profileContentSchema,
  type ProfileContent,
} from '../profiles/profile.schema.js';
import type { ProfileRoot } from '../profiles/profile.types.js';
import { profileBodySchema } from '../schemas/storyteller.schema.js';
import {
  builtinManifestSchema,
  type BuiltinManifest,
} from './builtin-manifest.schema.js';
import type {
  PreparedBuiltinProfile,
  PublishBuiltinRefusalCode,
  PublishBuiltinResult,
  Release,
} from './builtin.types.js';

/**
 * The prepared body and skills are exactly what the manifest names: the body
 * satisfies the profile body schema and has the manifest's UTF-8 length and
 * SHA-256, and the skills are the manifest's skills, once each, with its tree
 * digests.
 */
function findCorrespondenceRefusal({
  manifest,
  body,
  skills,
}: PreparedBuiltinProfile): PublishBuiltinRefusalCode | undefined {
  if (!profileBodySchema.safeParse(body).success) {
    return 'invalid-content';
  }
  if (
    Buffer.byteLength(body, 'utf8') !== manifest.profileByteLength ||
    bodySha256(body) !== manifest.profileBodySha256
  ) {
    return 'body-mismatch';
  }
  const digests = new Map(skills.map((skill) => [skill.name, skill.digest]));
  if (
    skills.length !== manifest.skills.length ||
    manifest.skills.some(
      (entry) => digests.get(entry.name) !== entry.treeDigest,
    )
  ) {
    return 'skill-mismatch';
  }
  return undefined;
}

/**
 * The manifest against its ordinary schema (unique skill names, bounds), so
 * release identity and persistence use only a valid manifest, and the prepared
 * body and skills against that manifest.
 */
export function checkPreparedRelease(
  prepared: PreparedBuiltinProfile,
): { manifest: BuiltinManifest } | { refusal: PublishBuiltinRefusalCode } {
  const parsed = builtinManifestSchema.safeParse(prepared.manifest);
  if (!parsed.success) {
    return { refusal: 'invalid-manifest' };
  }
  const manifest = parsed.data;
  const refusal = findCorrespondenceRefusal({ ...prepared, manifest });
  return refusal ? { refusal } : { manifest };
}

/** The same content contract as a custom save; undefined when the release breaks it. */
export function readReleaseContent(
  manifest: BuiltinManifest,
  body: string,
  skillVersionIds: ReadonlyMap<string, string>,
): ProfileContent | undefined {
  const parsed = profileContentSchema.safeParse({
    name: manifest.name,
    description: manifest.description,
    body,
    presentation: {},
    skillVersionIds: manifest.skills.map((entry) =>
      skillVersionIds.get(entry.name),
    ),
  });
  return parsed.success ? normalizeContent(parsed.data) : undefined;
}

/** A recorded sequence replays under the same digest and conflicts under another. */
export function decideRecordedRelease(
  release: Omit<Release, 'revisionId'>,
  recorded: { manifestDigest: string; revisionId: string },
): PublishBuiltinResult {
  return recorded.manifestDigest === release.manifestDigest
    ? { status: 'replayed', ...release, revisionId: recorded.revisionId }
    : { status: 'refused', code: 'conflict' };
}

/** What archiving or restoring a built-in does to the root found under its id. */
export function decideAvailabilityChange(
  root: ProfileRoot | undefined,
  expected: { profileId: string; key: string; archived: boolean },
): 'not-found' | 'integrity' | 'unchanged' | 'change' {
  if (!root) {
    return 'not-found';
  }
  if (
    root.kind !== 'builtin' ||
    root.builtinKey !== expected.key ||
    root.id !== expected.profileId
  ) {
    return 'integrity';
  }
  return root.isArchived === expected.archived ? 'unchanged' : 'change';
}
