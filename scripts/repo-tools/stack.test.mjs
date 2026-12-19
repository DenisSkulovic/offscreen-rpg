import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  deploymentsFromListJson,
  importRootsFromBootstrapLog,
  migrationFromJobJson,
  migrationStatusFromJobRead,
  nodesReadyFromListJson,
  readLiveStatusObservation,
} from './stack-observation.mjs';
import {
  reportStackStatus,
  runPlannedCommand,
  runStackCliArgv,
} from './stack.mjs';
import { EXPECTED_IMPORT_ROOTS } from './stack-health.mjs';
import {
  CONTEXT_NAME,
  MIN_MEM_AVAILABLE_KIB,
  readInfraPinFiles,
} from './stack-pins.mjs';

const hash = (c) => c.repeat(64);

test('migration state comes from the Job JSON', () => {
  assert.equal(migrationFromJobJson('  '), 'absent');
  assert.equal(
    migrationFromJobJson(JSON.stringify({ status: { succeeded: 1 } })),
    'complete',
  );
  assert.equal(
    migrationFromJobJson(JSON.stringify({ status: { failed: 1 } })),
    'failed',
  );
  assert.equal(
    migrationFromJobJson(JSON.stringify({ metadata: { name: 'j' } })),
    'running',
  );
  assert.equal(migrationFromJobJson('{}'), 'absent');
  assert.equal(
    migrationStatusFromJobRead({ state: 'unreadable' }),
    'unreadable',
  );
  assert.equal(migrationStatusFromJobRead({ state: 'absent' }), 'absent');
  assert.equal(
    migrationStatusFromJobRead({
      state: 'present',
      object: { status: { succeeded: 2 } },
    }),
    'complete',
  );
});

test('deployments and nodes are read from kubectl lists', () => {
  const list = JSON.stringify({
    items: [
      { metadata: { name: 'a' }, status: { replicas: 2, readyReplicas: 2 } },
      { metadata: { name: 'b' }, status: { replicas: 2, readyReplicas: 1 } },
      { metadata: { name: 'c' }, status: {} },
    ],
  });
  assert.deepEqual(deploymentsFromListJson('ns', list), [
    { namespace: 'ns', name: 'a', ready: true },
    { namespace: 'ns', name: 'b', ready: false },
    { namespace: 'ns', name: 'c', ready: false },
  ]);
  assert.deepEqual(deploymentsFromListJson('ns', '{}'), []);
  const ready = { status: { conditions: [{ type: 'Ready', status: 'True' }] } };
  const notReady = {
    status: { conditions: [{ type: 'Ready', status: 'False' }] },
  };
  assert.equal(
    nodesReadyFromListJson(JSON.stringify({ items: [ready] })),
    true,
  );
  assert.equal(
    nodesReadyFromListJson(JSON.stringify({ items: [ready, notReady] })),
    false,
  );
  assert.equal(nodesReadyFromListJson('{}'), false);
});

test('import roots come from the JSON receipt or the legacy line', () => {
  const receipt = {
    ok: true,
    match: 'yes',
    campaignCreated: false,
    catalogue: false,
    openingCandidate: false,
    worldRootHash: hash('a'),
    ruleRootHash: hash('b'),
    startRootHash: hash('c'),
  };
  const expected = { world: hash('a'), rule: hash('b'), start: hash('c') };
  assert.deepEqual(
    importRootsFromBootstrapLog(JSON.stringify(receipt)),
    expected,
  );
  assert.equal(
    importRootsFromBootstrapLog(JSON.stringify({ ...receipt, ok: false })),
    null,
  );
  assert.deepEqual(
    importRootsFromBootstrapLog(
      `content-bootstrap importer world=${hash('a')} rule=${hash('b')} start=${hash('c')}`,
    ),
    expected,
  );
  assert.equal(importRootsFromBootstrapLog('nothing'), null);
});

/** A kubectl stand-in answering by the argv it receives. */
function kubectlRunner(calls = []) {
  const ready = {
    status: { conditions: [{ type: 'Ready', status: 'True' }] },
  };
  return (argv) => {
    calls.push(argv);
    const text = argv.join(' ');
    if (text.includes('get nodes')) {
      return { status: 0, stdout: JSON.stringify({ items: [ready] }) };
    }
    if (text.includes('get job -n lab-edge game-migrate')) {
      return {
        status: 0,
        stdout: JSON.stringify({
          metadata: { name: 'game-migrate', namespace: 'lab-edge' },
          status: { succeeded: 1 },
        }),
      };
    }
    if (text.includes('-n lab-edge get deploy')) {
      return {
        status: 0,
        stdout: JSON.stringify({
          items: [
            {
              metadata: { name: 'game-web' },
              status: { replicas: 1, readyReplicas: 1 },
            },
          ],
        }),
      };
    }
    if (text.includes('logs job/release-fixture-reader')) {
      return {
        status: 0,
        stdout: `content-bootstrap reader world=${EXPECTED_IMPORT_ROOTS.world} rule=${EXPECTED_IMPORT_ROOTS.rule} start=${EXPECTED_IMPORT_ROOTS.start}`,
      };
    }
    return { status: 1, stderr: 'unexpected' };
  };
}

test('the live observation uses only read-only kubectl calls on the release context', () => {
  const calls = [];
  const observation = readLiveStatusObservation(kubectlRunner(calls));
  assert.equal(observation.context, CONTEXT_NAME);
  assert.equal(observation.nodesReady, true);
  assert.equal(observation.migration, 'complete');
  assert.deepEqual(observation.deployments, [
    { namespace: 'lab-edge', name: 'game-web', ready: true },
  ]);
  assert.equal(observation.pinnedObjectPresent, true);
  assert.deepEqual(observation.importRoots, EXPECTED_IMPORT_ROOTS);
  assert.ok(calls.every((argv) => argv[0] === 'kubectl'));
  assert.ok(
    calls.every((argv) => argv.includes('get') || argv.includes('logs')),
  );
  assert.ok(calls.every((argv) => argv.includes(CONTEXT_NAME)));
});

test('a silent cluster yields an unready observation', () => {
  const observation = readLiveStatusObservation(() => ({ status: 1 }));
  assert.equal(observation.nodesReady, false);
  assert.equal(observation.migration, 'unreadable');
  assert.deepEqual(observation.deployments, []);
  assert.equal(observation.importRoots, null);
  assert.equal(observation.pinnedObjectPresent, false);
});

test('status without a fixture read is never playable', () => {
  const observation = readLiveStatusObservation(kubectlRunner());
  const unchecked = reportStackStatus(observation);
  assert.equal(unchecked.ready, false);
  assert.deepEqual(unchecked.playable.diagnostics, [
    'Playable fixture was not read in this status call.',
  ]);
  assert.equal(
    reportStackStatus(observation, { fixtureChecked: true }).ready,
    false,
  );
});

const healthyProbes = () => ({
  commandsPresent: { docker: true, kind: true, kubectl: true },
  dockerDaemonOk: true,
  currentContext: CONTEXT_NAME,
  ownedClusterExists: true,
  memAvailableKib: MIN_MEM_AVAILABLE_KIB,
  apiPort: { occupied: true, ownedByCluster: true },
  ...readInfraPinFiles(),
});
const downInput = () => ({ probes: healthyProbes(), observation: {} });

test('planned commands are refused before any runs, and stop at the first failure', () => {
  const refused = runPlannedCommand('up', downInput(), () => {
    throw new Error('must not run');
  });
  assert.equal(refused.ok, false);
  assert.deepEqual(refused.ran, []);

  const seen = [];
  const failed = runPlannedCommand('down', downInput(), (argv) => {
    seen.push(argv);
    return seen.length === 3
      ? { status: 4, stderr: ' delete denied \n' }
      : { status: 0 };
  });
  assert.equal(failed.ok, false);
  assert.equal(failed.exitCode, 4);
  assert.deepEqual(failed.messages, ['delete denied']);
  assert.equal(failed.ran.length, 3);
  assert.deepEqual(failed.ran, seen);
  assert.equal(failed.commands.length, 11);

  const killed = runPlannedCommand('down', downInput(), () => ({
    status: null,
  }));
  assert.equal(killed.exitCode, 1);
  assert.match(killed.messages[0], /kubectl .* failed/);
});

test('a successful down prints each command it ran', async () => {
  const ran = [];
  const result = await cli(['down-under-lock'], {
    spawnSync: () => ({ status: 0 }),
    runner: (argv) => {
      ran.push(argv.join(' '));
      return { status: 0 };
    },
    collectProbes: async () => healthyProbes(),
    operationDeps: { disabled: true },
  });
  assert.equal(result.exitCode, 0);
  assert.equal(ran.length, 11);
  assert.deepEqual(result.logs, ran);
  assert.deepEqual(result.errors, []);
});

/** @param {string[]} argv */
async function cli(argv, deps) {
  const errors = [];
  const logs = [];
  const { error, log } = console;
  console.error = (...a) => errors.push(a.join(' '));
  console.log = (...a) => logs.push(a.join(' '));
  try {
    const result = await runStackCliArgv(argv, deps);
    return { ...result, errors, logs };
  } finally {
    console.error = error;
    console.log = log;
  }
}

test('retired and unknown commands exit 2', async () => {
  for (const command of ['up', 'reset']) {
    const result = await cli([command]);
    assert.equal(result.exitCode, 2);
    assert.match(result.errors[0], /retired/);
  }
  const usage = await cli(['bogus'], { runner: () => ({ status: 0 }) });
  assert.equal(usage.exitCode, 2);
  assert.match(usage.errors[0], /Usage/);
});

test('status prints a JSON report and exits 0', async () => {
  const result = await cli(['status'], { runner: kubectlRunner() });
  assert.equal(result.exitCode, 0);
  assert.equal(JSON.parse(result.logs[0]).ready, false);
});

test('down re-executes under the edge lock and returns its status', async () => {
  const spawned = [];
  const result = await cli(['down', 'x'], {
    spawnSync(command, args) {
      spawned.push([command, args]);
      return { status: 7 };
    },
  });
  assert.equal(result.exitCode, 7);
  assert.equal(spawned[0][0], 'bash');
  assert.deepEqual(spawned[0][1].slice(1, 2), ['--']);
  assert.deepEqual(spawned[0][1].slice(-2), ['down-under-lock', 'x']);
  const failed = await cli(['down'], {
    spawnSync: () => ({ error: new Error('x') }),
  });
  assert.equal(failed.exitCode, 1);
});

test('down-under-lock refuses when the lock is not held', async () => {
  const result = await cli(['down-under-lock'], {
    spawnSync: () => ({ status: 1 }),
    runner: () => {
      throw new Error('must not run');
    },
  });
  assert.equal(result.exitCode, 1);
  assert.match(result.errors[0], /lock is not held/);
});

test('down with a held lock refuses on a failed preflight without running kubectl', async () => {
  const ran = [];
  const result = await cli(['down-under-lock'], {
    spawnSync: () => ({ status: 0 }),
    runner: (argv) => {
      ran.push(argv);
      return { status: 0 };
    },
    collectProbes: async () => ({}),
    operationDeps: { disabled: true },
  });
  assert.equal(result.exitCode, 1);
  assert.ok(result.errors.length > 0);
  assert.deepEqual(ran, []);
});
