import { createHash } from 'node:crypto';
import { canonicalDigest, canonicalJson } from '../canonical.js';
import { PROFILE_ROOT_NAMESPACE, uuidV5 } from '../profiles/schemas.js';
import { canonicalCreativeDefaults } from '../settings/writer-facing.js';
import type { BuiltinManifest } from './manifest.js';

const BUILTIN_RELEASE_DIGEST_FORMAT = 'offscreen-builtin-profile-v1' as const;

function creativeDefaultsSha256OrNull(
  manifest: BuiltinManifest,
): string | null {
  const canonical = canonicalCreativeDefaults(
    manifest.creativeDefaults ?? null,
  );
  if (canonical === null) {
    return null;
  }
  return createHash('sha256')
    .update(canonicalJson(canonical), 'utf8')
    .digest('hex');
}

function sortedSkillPairs(
  manifest: BuiltinManifest,
): [string, string, string][] {
  return [...manifest.skills]
    .sort((a, b) => {
      if (a.name === b.name) {
        return 0;
      }
      return a.name < b.name ? -1 : 1;
    })
    .map(
      (skill) =>
        [skill.name, skill.sourceVersion, skill.treeDigest] as [
          string,
          string,
          string,
        ],
    );
}

/** SCP §3 release identity over manifest fields, independent of audit metadata. */
export function builtinReleaseDigest(manifest: BuiltinManifest): string {
  return canonicalDigest([
    BUILTIN_RELEASE_DIGEST_FORMAT,
    manifest.key,
    manifest.sourceSequence,
    manifest.name,
    manifest.description,
    null,
    manifest.profileByteLength,
    manifest.profileBodySha256,
    creativeDefaultsSha256OrNull(manifest),
    sortedSkillPairs(manifest),
  ]);
}

/** Stable built-in root id, domain-separated from custom profile roots. */
export function builtinRootId(key: string): string {
  return uuidV5(PROFILE_ROOT_NAMESPACE, canonicalJson(['builtin', key]));
}
