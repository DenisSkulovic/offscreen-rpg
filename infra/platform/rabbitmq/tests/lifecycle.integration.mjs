import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import process from 'node:process';
import { test } from 'vitest';

import { readKindProfile } from '../../../clusters/kind/manager/config.mjs';
import { RELEASE_BASELINE_NAMESPACE } from '../../common/commands.mjs';
import { acquireRabbitmqLock } from '../custody.mjs';
import { lockedEnsureRabbitmq } from '../install.mjs';

const releaseKind = readKindProfile('release');

function ok(stdout = '', status = 0) {
  return {
    ok: status === 0,
    status,
    stdout,
    stderr: '',
    timedOut: false,
    missing: false,
    ambiguous: false,
  };
}

const absentInventory = () => ({
  state: 'absent',
  reason: 'fresh-absent',
  targetBroker: { state: 'absent' },
});

test('fresh ensure runs census before the first create', () => {
  const calls = [];
  let censusCalls = 0;
  const lock = acquireRabbitmqLock(releaseKind.contextName, {
    commonDir: mkdtempSync(join(tmpdir(), 'rabbitmq-stage-')),
  });
  const prior = process.env.OFFSCREEN_RABBITMQ_ENSURE;
  process.env.OFFSCREEN_RABBITMQ_ENSURE = 'authorized';
  try {
    lockedEnsureRabbitmq(
      'release',
      releaseKind.contextName,
      process.hrtime.bigint() + 120_000_000_000n,
      lock.lockFd,
      {
        skipWaits: true,
        skipTargetAssert: true,
        baselineUid: 'baseline-uid-1',
        observeInventory: () => {
          censusCalls += 1;
          return absentInventory();
        },
        run: (command, args) => {
          calls.push([command, ...args]);
          const joined = args.join(' ');
          if (
            joined.includes(RELEASE_BASELINE_NAMESPACE) &&
            joined.includes('namespace')
          ) {
            return ok(
              JSON.stringify({
                metadata: {
                  name: RELEASE_BASELINE_NAMESPACE,
                  uid: 'baseline-uid-1',
                  labels: { 'offscreen.rpg/lab': 'disposable' },
                },
              }),
            );
          }
          if (joined.includes('storageclass')) {
            return ok('storageclass.storage.k8s.io/local-path\n');
          }
          if (joined.includes('create') && !joined.includes('dry-run')) {
            return ok('', 0);
          }
          return ok('');
        },
      },
    );
    const firstCreate = calls.findIndex((call) => {
      const joined = call.join(' ');
      return joined.includes('create') && !joined.includes('dry-run');
    });
    assert.ok(censusCalls > 0);
    assert.ok(firstCreate >= 0);
    assert.equal(
      calls.some((call) => call.join(' ').includes(' apply ')),
      false,
    );
    assert.equal(
      calls.some((call) => call.join(' ').includes(' delete ')),
      false,
    );
  } finally {
    lock.release();
    if (prior === undefined) delete process.env.OFFSCREEN_RABBITMQ_ENSURE;
    else process.env.OFFSCREEN_RABBITMQ_ENSURE = prior;
  }
});

test('baseline uid mismatch refuses before write phase', () => {
  const lock = acquireRabbitmqLock(releaseKind.contextName, {
    commonDir: mkdtempSync(join(tmpdir(), 'rabbitmq-uid-')),
  });
  const prior = process.env.OFFSCREEN_RABBITMQ_ENSURE;
  process.env.OFFSCREEN_RABBITMQ_ENSURE = 'authorized';
  let baselineReads = 0;
  try {
    const result = lockedEnsureRabbitmq(
      'release',
      releaseKind.contextName,
      process.hrtime.bigint() + 120_000_000_000n,
      lock.lockFd,
      {
        skipWaits: true,
        skipTargetAssert: true,
        baselineUid: 'baseline-1',
        observeInventory: absentInventory,
        run: (_command, args) => {
          const joined = args.join(' ');
          if (
            joined.includes(RELEASE_BASELINE_NAMESPACE) &&
            joined.includes('namespace')
          ) {
            baselineReads += 1;
            return ok(
              JSON.stringify({
                metadata: {
                  name: RELEASE_BASELINE_NAMESPACE,
                  uid: baselineReads === 1 ? 'baseline-1' : 'baseline-2',
                  labels: { 'offscreen.rpg/lab': 'disposable' },
                },
              }),
            );
          }
          if (joined.includes('storageclass')) {
            return ok('storageclass.storage.k8s.io/local-path\n');
          }
          if (
            joined.includes('rabbitmqclusters.rabbitmq.com') &&
            joined.includes('-A')
          ) {
            return ok(JSON.stringify({ items: [] }));
          }
          if (joined.includes('create') && !joined.includes('dry-run')) {
            return ok();
          }
          return ok('');
        },
      },
    );
    assert.equal(result.ok, false);
    assert.equal(result.reasonCode, 'baseline-uid-mismatch');
  } finally {
    lock.release();
    if (prior === undefined) delete process.env.OFFSCREEN_RABBITMQ_ENSURE;
    else process.env.OFFSCREEN_RABBITMQ_ENSURE = prior;
  }
});
