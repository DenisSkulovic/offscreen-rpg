import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { execPath } from 'node:process';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  chmodSync,
  existsSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';

const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const STACK_MJS_MODULE = new URL('./stack.mjs', import.meta.url);
import {
  runStackPreflight,
  readInfraPinFiles,
  CONTEXT_NAME,
  MIN_MEM_AVAILABLE_KIB,
} from './stack-preflight.mjs';
import { assertReleaseDownAllowlist, buildStackPlan } from './stack-lifecycle.mjs';
import { EXPECTED_IMPORT_ROOTS } from '../../infra/verification/release-acceptance/turn03/fixture-import-roots.mjs';
import { runPlannedCommand, runStackCliArgv } from './stack.mjs';

const PRESERVE_NAMESPACES = ['lab-postgres', 'lab-objects', 'lab-temporal', 'lab-content-bootstrap'];

function healthyProbes(overrides = {}) {
  const pins = readInfraPinFiles();
  return {
    commandsPresent: { docker: true, kind: true, kubectl: true },
    dockerDaemonOk: true,
    currentContext: CONTEXT_NAME,
    ownedClusterExists: false,
    memAvailableKib: MIN_MEM_AVAILABLE_KIB,
    apiPort: { occupied: false, ownedByCluster: false },
    kindYamlText: pins.kindYamlText,
    libShText: pins.libShText,
    ...overrides,
  };
}

function defaultObservation(overrides = {}) {
  return {
    clusterPresent: false,
    migration: 'complete',
    importRoots: { ...EXPECTED_IMPORT_ROOTS },
    ...overrides,
  };
}

function mutateEquivalentCommands(commands) {
  return commands.filter((cmd) => {
    const joined = cmd.join(' ');
    if (cmd[0] === 'bash') return true;
    if (joined.includes('kubectl') && joined.includes('delete')) return true;
    return false;
  });
}

function assertNoForbiddenDownPattern(commands) {
  const flat = commands.map((c) => c.join(' ')).join('\n');
  for (const ns of PRESERVE_NAMESPACES) {
    assert.ok(!flat.includes(ns), `down must not target preserve namespace ${ns}`);
  }
  assert.ok(!/pvc/i.test(flat), 'down must not delete pvc');
  assert.ok(!/\bkind\s+delete\b/i.test(flat), 'down must not kind delete');
  assert.ok(!/docker\s+volume/i.test(flat), 'down must not touch docker volume');
  assert.ok(!/port-forward/i.test(flat), 'plan must not port-forward');
}

test('foreign context probes refuse up/reset before preflight and down with empty commands', () => {
  const probes = healthyProbes({ currentContext: 'minikube' });
  assert.equal(runStackPreflight(probes).ok, false);
  const observation = defaultObservation();
  for (const command of /** @type {const} */ (['up', 'reset'])) {
    const plan = buildStackPlan({
      command,
      probes,
      observation,
      confirmation: 'kind-offscreen-release',
    });
    assert.equal(plan.ok, false);
    assert.equal(plan.exitCode, 2);
    assert.deepEqual(plan.commands, []);
    assert.ok(plan.messages.some((m) => /retired/.test(m)));
  }
  const down = buildStackPlan({
    command: 'down',
    probes,
    observation,
  });
  assert.equal(down.ok, false);
  assert.equal(down.exitCode, 1);
  assert.deepEqual(down.commands, []);
  assert.equal(mutateEquivalentCommands(down.commands).length, 0);
  assert.deepEqual(down.urls, []);
});

test('up and reset of the retired legacy release stack are refused with no command, whatever the cluster state', () => {
  for (const command of /** @type {const} */ (['up', 'reset'])) {
    for (const observation of [
      defaultObservation(),
      defaultObservation({ clusterPresent: true, migration: 'failed' }),
      defaultObservation({ clusterPresent: true }),
    ]) {
      const plan = buildStackPlan({
        command,
        probes: healthyProbes({ ownedClusterExists: observation.clusterPresent }),
        observation,
        confirmation: 'kind-offscreen-release',
      });
      assert.equal(plan.ok, false, command);
      assert.equal(plan.exitCode, 2);
      assert.deepEqual(plan.commands, []);
      assert.ok(plan.messages.some((m) => /retired/.test(m) && m.includes('deployment-testing.md')));
    }
  }
});

test('down deletes allowlist only; preserves cluster data namespaces', () => {
  const plan = buildStackPlan({
    command: 'down',
    probes: healthyProbes(),
    observation: defaultObservation({ clusterPresent: true }),
  });
  assert.equal(plan.ok, true);
  assert.equal(plan.exitCode, 0);
  assert.ok(plan.commands.length > 0);
  assert.ok(plan.commands.every((c) => c[0] === 'kubectl' && c.includes('delete')));
  assertNoForbiddenDownPattern(plan.commands);
});

test('down plan does not mutate cluster or platform backing; reset is refused', () => {
  const down = buildStackPlan({
    command: 'down',
    probes: healthyProbes(),
    observation: defaultObservation({ clusterPresent: true }),
  });
  const flat = down.commands.map((cmd) => cmd.join(' ')).join('\n');
  assert.ok(!flat.includes('platform.mjs'), 'down must not run platform ensure');
  assert.ok(!flat.includes('install.sh'), 'down must not install app release');
  const reset = buildStackPlan({
    command: 'reset',
    probes: healthyProbes({ currentContext: null }),
    confirmation: 'kind-offscreen-release',
    observation: defaultObservation(),
  });
  assert.equal(reset.ok, false);
  assert.equal(reset.exitCode, 2);
  assert.deepEqual(reset.commands, []);
});

test('owned downAllowlist matches eleven release workloads and fixture import roots stay canonical', () => {
  const ownedPath = join(REPO_ROOT, 'infra/environments/release/owned-app-resources.json');
  const owned = JSON.parse(readFileSync(ownedPath, 'utf8'));
  assertReleaseDownAllowlist(owned.downAllowlist);
  assert.deepEqual(owned.preserveNamespaces, PRESERVE_NAMESPACES);
  assert.equal(owned.downAllowlist.length, 11);
  assert.ok(owned.downAllowlist.some((e) => e.kind === 'Job' && e.name === 'game-migrate'));
  assert.ok(owned.downAllowlist.some((e) => e.kind === 'HTTPRoute' && e.name === 'game-edge-routes'));
  assert.ok(!('clusterName' in owned));
  assert.ok(!('contextName' in owned));
  assert.ok(!('resetConfirmation' in owned));
  assert.ok(!('expectedImportRoots' in owned));
  assert.ok(!('clusterUp' in owned));
  assert.ok(!('clusterReset' in owned));
  assert.ok(!('releasePlatformEnsure' in owned));
  assert.ok(!('releaseInstall' in owned));
});

function stubStackCliEnv() {
  const stubDir = mkdtempSync(join(tmpdir(), 'stack-cli-stub-path-'));
  const stateRoot = mkdtempSync(join(tmpdir(), 'stack-cli-monitor-'));
  const home = mkdtempSync(join(tmpdir(), 'stack-cli-home-'));
  const stubLog = join(stubDir, 'stub.log');
  for (const name of ['bash', 'kind', 'kubectl', 'docker', 'helm', 'pnpm']) {
    const script = join(stubDir, name);
    writeFileSync(
      script,
      '#!/usr/bin/env sh\necho "$@" >> "$STUB_LOG"\nexit 97\n',
    );
    chmodSync(script, 0o755);
  }
  return {
    env: {
      PATH: stubDir,
      STUB_LOG: stubLog,
      HOME: home,
      OFFSCREEN_MONITOR_STATE_ROOT: stateRoot,
    },
    stubLog,
    stateRoot,
  };
}

test('INFRA-E2-B1b imported CLI rejects up and reset before probes or runner', async () => {
  const stateRoot = mkdtempSync(join(tmpdir(), 'stack-imported-monitor-'));
  for (const argv of [['up'], ['reset', 'kind-offscreen-release'], ['up', 'kind-offscreen-release']]) {
    let runnerCalls = 0;
    let probeCalls = 0;
    let spawnCalls = 0;
    const result = await runStackCliArgv(argv, {
      runner: () => {
        runnerCalls += 1;
        return { status: 0 };
      },
      collectProbes: () => {
        probeCalls += 1;
        return healthyProbes();
      },
      spawnSync: () => {
        spawnCalls += 1;
        return { status: 0 };
      },
      operationDeps: { stateRoot, skipGit: true },
    });
    assert.equal(result.exitCode, 2);
    assert.equal(runnerCalls, 0);
    assert.equal(probeCalls, 0);
    assert.equal(spawnCalls, 0);
    assert.equal(readdirSync(stateRoot).length, 0);
  }
});

test('INFRA-E2-B1b imported plan rejects up and reset with empty commands', () => {
  const observation = defaultObservation();
  for (const command of /** @type {const} */ (['up', 'reset'])) {
    const plan = buildStackPlan({
      command,
      probes: healthyProbes(),
      observation,
      confirmation: 'kind-offscreen-release',
    });
    assert.equal(plan.ok, false);
    assert.equal(plan.exitCode, 2);
    assert.deepEqual(plan.commands, []);
    let calls = 0;
    runPlannedCommand(
      command,
      { probes: healthyProbes(), observation, confirmation: 'kind-offscreen-release' },
      () => {
        calls += 1;
        return { status: 0 };
      },
    );
    assert.equal(calls, 0);
  }
});

for (const argvSuffix of [['up'], ['reset', 'kind-offscreen-release']]) {
  test(`INFRA-E2-B1b direct stack.mjs rejects ${argvSuffix[0]} without stubs`, () => {
    const { env, stubLog, stateRoot } = stubStackCliEnv();
    const result = spawnSync(
      execPath,
      [fileURLToPath(STACK_MJS_MODULE), ...argvSuffix],
      { env, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] },
    );
    assert.equal(result.status, 2);
    assert.match(result.stderr ?? '', /retired/);
    assert.equal(existsSync(stubLog), false);
    const stateEntries = existsSync(stateRoot) ? readdirSync(stateRoot) : [];
    assert.equal(stateEntries.length, 0);
  });
}

test('INFRA-E2-B1b stack.mjs has no dashboard or TTY activation path', () => {
  const stackSource = readFileSync(fileURLToPath(STACK_MJS_MODULE), 'utf8');
  assert.equal(existsSync(join(REPO_ROOT, 'scripts/repo-tools/stack-dashboard.mjs')), false);
  assert.doesNotMatch(stackSource, /isTTY/);
  assert.doesNotMatch(stackSource, /stack-dashboard/);
});

test('INFRA-E2-B1b direct stack.mjs up on a TTY exits 2 without stubs', async (t) => {
  const scriptPath = '/usr/bin/script';
  if (!existsSync(scriptPath)) {
    t.skip('no pty tool');
    return;
  }
  const { env, stubLog, stateRoot } = stubStackCliEnv();
  const result = spawnSync(
    scriptPath,
    ['-qec', `${execPath} ${fileURLToPath(STACK_MJS_MODULE)} up`, '/dev/null'],
    { env, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] },
  );
  assert.equal(result.status, 2);
  assert.equal(existsSync(stubLog), false);
  const stateEntries = existsSync(stateRoot) ? readdirSync(stateRoot) : [];
  assert.equal(stateEntries.length, 0);
});

test('assertReleaseDownAllowlist refuses extra resources and forbidden kinds', () => {
  const ownedPath = join(REPO_ROOT, 'infra/environments/release/owned-app-resources.json');
  const owned = JSON.parse(readFileSync(ownedPath, 'utf8'));
  const extra = [...owned.downAllowlist, { namespace: 'lab-edge', kind: 'Secret', name: 'leak' }];
  assert.throws(() => assertReleaseDownAllowlist(extra), /exactly 11 entries/);
  assert.throws(() => assertReleaseDownAllowlist(null), /must be an array/);
  const forbiddenKind = owned.downAllowlist.map((entry, index) =>
    index === 0 ? { ...entry, kind: 'Namespace' } : entry,
  );
  assert.throws(() => assertReleaseDownAllowlist(forbiddenKind), /forbids kind/);
});
const EDGE_LOCK_SCRIPT = join(REPO_ROOT, 'infra/environments/release/edge-route-lock.sh');
const STACK_MJS = join(REPO_ROOT, 'scripts/repo-tools/stack.mjs');

/** Fake spawnSync recorder; no process is started. */
function fakeSpawn(results) {
  const calls = [];
  const fn = (command, args, options) => {
    calls.push({ command, args, options });
    return results.shift() ?? { status: 0 };
  };
  return { fn, calls };
}

test('real stack down re-executes itself under the shared edge lock (fake spawn, nothing runs)', async () => {
  const spawn = fakeSpawn([{ status: 0 }]);
  const result = await runStackCliArgv(['down'], { spawnSync: spawn.fn });
  assert.equal(result.exitCode, 0);
  assert.equal(spawn.calls.length, 1);
  assert.equal(spawn.calls[0].command, 'bash');
  assert.deepEqual(spawn.calls[0].args, [EDGE_LOCK_SCRIPT, '--', execPath, STACK_MJS, 'down-under-lock']);
  assert.equal(spawn.calls[0].options.stdio, 'inherit');
});

test('stack down fails closed when the lock wrapper refuses, errors or is signalled', async () => {
  const busy = await runStackCliArgv(['down'], { spawnSync: fakeSpawn([{ status: 1 }]).fn });
  assert.equal(busy.exitCode, 1);
  const errored = await runStackCliArgv(['down'], { spawnSync: fakeSpawn([{ error: new Error('ENOENT'), status: null }]).fn });
  assert.equal(errored.exitCode, 1);
  const signalled = await runStackCliArgv(['down'], { spawnSync: fakeSpawn([{ status: null }]).fn });
  assert.equal(signalled.exitCode, 1);
});

test('down-under-lock refuses when verify-fd9 fails and never reaches the runner or probes', async () => {
  for (const failing of [{ status: 1 }, { status: null, error: new Error('spawn failed') }]) {
    const spawn = fakeSpawn([failing]);
    let runnerCalls = 0;
    let probeCalls = 0;
    const errors = [];
    const original = console.error;
    console.error = (...a) => errors.push(a.join(' '));
    try {
      const result = await runStackCliArgv(['down-under-lock'], {
        spawnSync: spawn.fn,
        runner: () => { runnerCalls += 1; return { ok: true, status: 0, stdout: '', stderr: '' }; },
        collectProbes: () => { probeCalls += 1; return healthyProbes(); },
      });
      assert.equal(result.exitCode, 1);
    } finally {
      console.error = original;
    }
    assert.equal(runnerCalls, 0);
    assert.equal(probeCalls, 0);
    assert.equal(spawn.calls.length, 1);
    assert.deepEqual(spawn.calls[0].args, [EDGE_LOCK_SCRIPT, '--verify-fd9']);
    assert.equal(spawn.calls[0].options.stdio[9], 9, 'verify inherits FD 9');
    assert.ok(errors.some((m) => /release edge lock is not held/.test(m)));
  }
});

test('injected-runner down skips the wrapper; plan commands stay the unchanged allowlist deletes', async () => {
  const spawn = fakeSpawn([]);
  const ran = [];
  const errors = [];
  const original = console.error;
  console.error = (...a) => errors.push(a.join(' '));
  try {
    await runStackCliArgv(['down'], {
      spawnSync: spawn.fn,
      runner: (argv) => { ran.push(argv); return { ok: true, status: 0, stdout: '', stderr: '' }; },
      collectProbes: () => healthyProbes({ currentContext: 'minikube' }),
      operationDeps: { runId: 'test', now: () => 0 },
    });
  } catch {
    // tracked-entrypoint plumbing is not under test; only the absence of the wrapper is.
  } finally {
    console.error = original;
  }
  assert.equal(spawn.calls.length, 0);
  assert.ok(ran.every((c) => c[0] === 'kubectl' && c.includes('delete')) || ran.length === 0);
});

test('destroy.sh still takes the shared lock before the first cluster read (manual recovery only)', () => {
  const text = readFileSync(join(REPO_ROOT, 'infra/clusters/kind/release/destroy.sh'), 'utf8');
  const lock = text.indexOf('acquire_release_edge_lock || exit 1');
  assert.ok(lock > 0);
  assert.match(text, /source .*environments\/release\/edge-route-lock\.sh/);
  const code = text.slice(lock + 1).split('\n').filter((l) => !l.trim().startsWith('#')).join('\n');
  assert.match(code, /kubectl|kind|docker/);
  const before = text.slice(0, lock).split('\n').filter((l) => !l.trim().startsWith('#')).join('\n');
  assert.doesNotMatch(before, /\b(kubectl|docker)\b|\bkind (get|delete)/);
});
