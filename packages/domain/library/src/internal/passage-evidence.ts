import type { Sha256, UUID } from '../contracts/index.js';
import { parseUuid } from '../contracts/index.js';
import { LibraryError } from '../server/capture.js';
import { assertEvidenceSnapshotDigest } from './evidence.js';

/**
 * Private sparseDelta metadata of a passage preparation. `evidenceSnapshotDigest` is internal:
 * null until evidence bytes were verified, then the exact evidence-snapshot digest. It is not a
 * public commitment format.
 */
export type PassageReservedSparseDelta = Readonly<{
  candidates: readonly Readonly<{
    artifactId: UUID;
    memberId: UUID;
    versionId: UUID;
  }>[];
  parentOrdinal: number;
  parentMemberCount: number;
  evidenceSnapshotDigest: Sha256 | null;
}>;

const LOWER_SHA256 = /^[0-9a-f]{64}$/;

function exactKeys(value: object, keys: readonly string[]): void {
  const actual = Object.keys(value).sort();
  const expected = [...keys].sort();
  if (actual.length !== expected.length || actual.some((key, i) => key !== expected[i])) {
    throw new LibraryError('corrupt');
  }
}

/** STRICT parser: exact key set, lowercase sha256 or null. */
export function parsePassageSparseDelta(raw: unknown): PassageReservedSparseDelta {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) {
    throw new LibraryError('corrupt');
  }
  exactKeys(raw, ['candidates', 'parentOrdinal', 'parentMemberCount', 'evidenceSnapshotDigest']);
  const record = raw as Record<string, unknown>;
  if (
    !Array.isArray(record.candidates) ||
    typeof record.parentOrdinal !== 'number' ||
    typeof record.parentMemberCount !== 'number'
  ) {
    throw new LibraryError('corrupt');
  }
  const digest = record.evidenceSnapshotDigest;
  if (digest !== null && (typeof digest !== 'string' || !LOWER_SHA256.test(digest))) {
    throw new LibraryError('corrupt');
  }
  const candidates = record.candidates.map((entry) => {
    if (typeof entry !== 'object' || entry === null || Array.isArray(entry)) {
      throw new LibraryError('corrupt');
    }
    exactKeys(entry, ['artifactId', 'memberId', 'versionId']);
    const row = entry as Record<string, unknown>;
    return {
      artifactId: parseUuid(row.artifactId),
      memberId: parseUuid(row.memberId),
      versionId: parseUuid(row.versionId),
    };
  });
  return {
    candidates,
    parentOrdinal: record.parentOrdinal,
    parentMemberCount: record.parentMemberCount,
    evidenceSnapshotDigest: digest as Sha256 | null,
  };
}

/** Verified/settled/adopted preparations must retain a nonnull digest equal to the recomputed one. */
export function assertRetainedPassageEvidenceDigest(
  retained: Sha256 | null,
  current: Sha256,
): void {
  if (retained === null) {
    throw new LibraryError('conflict');
  }
  assertEvidenceSnapshotDigest(retained, current);
}

export type PassageEvidenceDigestDecision = 'persist' | 'keep';

/**
 * Pre-permit decision. Null retained digest: persist the freshly verified digest only if the
 * current recheck equals it. Retained digest: must equal both the verified and current digests
 * (recovery never replaces a retained digest).
 */
export function decidePassageEvidenceDigestBeforePermit(
  retained: Sha256 | null,
  verified: Sha256,
  current: Sha256,
): PassageEvidenceDigestDecision {
  assertEvidenceSnapshotDigest(verified, current);
  if (retained === null) {
    return 'persist';
  }
  assertEvidenceSnapshotDigest(retained, verified);
  return 'keep';
}
