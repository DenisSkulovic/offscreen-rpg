import assert from 'node:assert/strict';
import { test } from 'vitest';
import { runPlatformCommand } from '../../common/commands.mjs';
import { RELEASE_CNPG_CLUSTER } from '../config.mjs';
import { renderOwnedPostgresCluster } from '../topology.mjs';

function helmRun(command, args, options) {
  if (command !== 'helm') {
    return {
      ok: false,
      status: 1,
      stdout: '',
      stderr: 'unexpected command',
      timedOut: false,
      missing: false,
    };
  }
  return runPlatformCommand(command, args, options);
}

test('negative: owned render refuses invalid owner, name, count, baseline, and deps', () => {
  const valid = {
    profileId: 'release',
    ownerId: 'agent01',
    clusterName: 'pg-agent01',
    instances: 2,
  };
  assert.throws(
    () =>
      renderOwnedPostgresCluster(
        { ...valid, ownerId: 'Agent-01' },
        { run: helmRun },
      ),
    /ownerId must be a lowercase DNS label/,
  );
  assert.throws(
    () =>
      renderOwnedPostgresCluster(
        { ...valid, ownerId: 'a'.repeat(25) },
        { run: helmRun },
      ),
    /ownerId must be a lowercase DNS label/,
  );
  assert.throws(
    () =>
      renderOwnedPostgresCluster(
        { ...valid, clusterName: RELEASE_CNPG_CLUSTER },
        { run: helmRun },
      ),
    /reserved for baseline cluster/,
  );
  assert.throws(
    () =>
      renderOwnedPostgresCluster({ ...valid, instances: 0 }, { run: helmRun }),
    /positive safe integer instance count/,
  );
  assert.throws(
    () =>
      renderOwnedPostgresCluster(
        { ...valid, instances: 2 },
        { run: helmRun, stdinOverlay: { instances: 99 } },
      ),
    /unsupported owned render dependency/,
  );
});
