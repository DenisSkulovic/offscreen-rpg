import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import process from 'node:process';
import { test } from 'vitest';

import { readKindProfile } from '../../../clusters/kind/manager/config.mjs';
import { acquireCustody, custodyPaths } from '../custody.mjs';

const releaseKind = readKindProfile('release');

/**
 * @param {string} lockPath
 * @param {{ waitSec?: number }} [options]
 */
function flockContender(lockPath, options = {}) {
  const args = ['--exclusive'];
  if (options.waitSec === undefined) {
    args.push('-n');
  } else {
    args.push('--wait', String(options.waitSec));
  }
  args.push(lockPath, process.execPath, '-e', '0');
  return spawnSync('flock', args, { encoding: 'utf8' });
}

/** @param {string} stateRoot */
function prepareState(stateRoot, contextName = releaseKind.contextName) {
  const paths = custodyPaths(stateRoot, contextName);
  mkdirSync(paths.lockDirectory, { recursive: true, mode: 0o700 });
  return paths;
}

/**
 * @param {string} [phase]
 * @param {string | null} [targetNamespaceUid]
 */
function ensureRequest(phase = 'namespace', targetNamespaceUid = null) {
  return {
    phase,
    operation: 'ensure',
    details: {},
    tuple: {
      profileId: 'release',
      contextName: releaseKind.contextName,
      clusterName: releaseKind.clusterName,
      port: 6443,
      dockerContext: 'default',
      dockerControlPlaneId: '0123456789abcdef',
      dockerEndpointHost: 'unix:///var/run/docker.sock',
      caSha256: 'ab'.repeat(32),
      kubeSystemUid: 'kube-system-uid',
      baselineUid: 'baseline-uid',
      targetNamespaceUid:
        phase === 'namespace'
          ? targetNamespaceUid
          : (targetNamespaceUid ?? 'namespace-uid'),
    },
  };
}

test('concurrent holders contend on the same context lock', async () => {
  const stateRoot = mkdtempSync(join(tmpdir(), 'obs-custody-contend-'));
  const paths = prepareState(stateRoot);
  const first = await acquireCustody(releaseKind.contextName, {
    stateRoot,
    lockWaitSec: 5,
  });
  const blocked = flockContender(paths.lockPath);
  assert.equal(blocked.status, 1);
  first.begin(ensureRequest());
  first.close();
  const after = flockContender(paths.lockPath);
  assert.equal(after.status, 0);
  rmSync(stateRoot, { recursive: true, force: true });
});
