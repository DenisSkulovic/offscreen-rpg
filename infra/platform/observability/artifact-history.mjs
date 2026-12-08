/**
 * Pure, frozen Helm revision table for the observability stack (OBS-E2-01 T02).
 * No I/O. Each list is ordered by Helm revision 1..N: the last entry is the
 * deployed latest, earlier entries are retained superseded revisions.
 */

export const HISTORY_ROLES = Object.freeze([
  'collector',
  'prometheus',
  'grafana',
  'loki',
  'tempo',
]);

function deepFreeze(value) {
  if (value && typeof value === 'object' && !Object.isFrozen(value)) {
    Object.freeze(value);
    for (const child of Object.values(value)) deepFreeze(child);
  }
  return value;
}

function row(profileId, id, artifactId) {
  return {
    profileId,
    id,
    artifactId,
    releases: {
      collector: [artifactId],
      prometheus: [artifactId],
      grafana: [artifactId],
      loki: [artifactId],
      tempo: [artifactId],
    },
  };
}

export const ARTIFACT_HISTORY_ROWS = deepFreeze([
  row('release', 'release-e1', 'release-e1'),
]);

function fail(message) {
  throw new Error(`artifact-history: ${message}`);
}

/** Select a final row by profile AND unique history ID. */
export function lookupArtifactHistoryRow(profileId, historyId) {
  if (typeof profileId !== 'string' || typeof historyId !== 'string') {
    fail('profileId and historyId are required strings');
  }
  const matches = ARTIFACT_HISTORY_ROWS.filter((r) => r.id === historyId);
  if (matches.length === 0) fail(`unknown history id ${historyId}`);
  if (matches.length > 1) fail(`ambiguous history id ${historyId}`);
  if (matches[0].profileId !== profileId) {
    fail(`history id ${historyId} does not belong to profile ${profileId}`);
  }
  return matches[0];
}
