import assert from 'node:assert/strict';
import { test } from 'vitest';

import {
  ARTIFACT_HISTORY_ROWS,
  HISTORY_ROLES,
  lookupArtifactHistoryRow,
} from '../artifact-history.mjs';
import { OBSERVABILITY_RELEASE_ORDER } from '../artifacts.mjs';

const R = 'release-e1';

const EXPECTED = [
  {
    profileId: 'release',
    id: R,
    artifactId: R,
    releases: {
      collector: [R],
      prometheus: [R],
      grafana: [R],
      loki: [R],
      tempo: [R],
    },
  },
];

test('roles equal the source release roles', () => {
  assert.deepEqual(
    [...HISTORY_ROLES].sort(),
    OBSERVABILITY_RELEASE_ORDER.map((r) => r.role).sort(),
  );
});

test('the final release row is exact', () => {
  assert.deepEqual(ARTIFACT_HISTORY_ROWS, EXPECTED);
});

test('structures are deeply frozen', () => {
  assert.ok(Object.isFrozen(ARTIFACT_HISTORY_ROWS));
  for (const row of ARTIFACT_HISTORY_ROWS) {
    assert.ok(Object.isFrozen(row));
    assert.ok(Object.isFrozen(row.releases));
    for (const list of Object.values(row.releases)) {
      assert.ok(Object.isFrozen(list));
    }
  }
  assert.throws(() => ARTIFACT_HISTORY_ROWS[0].releases.collector.push('x'));
});

test('final lookup returns the exact row for profile and id', () => {
  assert.equal(
    lookupArtifactHistoryRow('release', R),
    ARTIFACT_HISTORY_ROWS[0],
  );
});

test('final lookup throws on wrong tuple, unknown profile or id, other profile', () => {
  assert.throws(() => lookupArtifactHistoryRow('release', 'nope'));
  assert.throws(() => lookupArtifactHistoryRow('staging', R));
  assert.throws(() => lookupArtifactHistoryRow('dev', R));
  assert.throws(() => lookupArtifactHistoryRow('release', 2));
  assert.throws(() => lookupArtifactHistoryRow('release'));
});
