#!/usr/bin/env node
import { spawnSync } from 'node:child_process';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import process from 'node:process';
import { readPlatformObject } from '../../infra/platform/common/commands.mjs';
import { runTrackedEntrypoint } from '../../infra/monitoring/operation-entrypoint.mjs';
import { collectDefaultProbes, CONTEXT_NAME } from './stack-preflight.mjs';
import { buildStackPlan } from './stack-lifecycle.mjs';
import { assessStackHealth, EXPECTED_IMPORT_ROOTS } from './stack-health.mjs';

const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const EDGE_LOCK_SCRIPT = resolve(
  REPO_ROOT,
  'infra/environments/release/edge-route-lock.sh',
);

/**
 * @param {'up' | 'down' | 'reset'} command
 * @param {{ probes: import('./stack-preflight.mjs').StackPreflightProbes, observation: { clusterPresent: boolean, migration: 'absent' | 'running' | 'complete' | 'failed' | 'unreadable', importRoots: { world: string, rule: string, start: string } | null }, confirmation?: string }} input
 * @param {(argv: string[]) => { status: number | null, stdout?: string, stderr?: string }} runner
 */
export function runPlannedCommand(command, input, runner) {
  const plan = buildStackPlan({ ...input, command });
  if (!plan.ok) {
    return { ...plan, ran: [] };
  }
  /** @type {string[][]} */
  const ran = [];
  for (const argv of plan.commands) {
    const result = runner(argv);
    ran.push(argv);
    if (result.status !== 0) {
      const detail = (result.stderr ?? '').trim() || `${argv.join(' ')} failed`;
      return {
        ok: false,
        exitCode:
          result.status === null || result.status === undefined
            ? 1
            : result.status,
        commands: plan.commands,
        ran,
        messages: [detail],
        urls: /** @type {[]} */ ([]),
      };
    }
  }
  return { ...plan, ran };
}

/**
 * @param {import('./stack-health.mjs').StackHealthObservation} observation
 * @param {{ fixtureChecked?: boolean }} [options]
 */
export function reportStackStatus(observation, options = {}) {
  const fixtureChecked = options.fixtureChecked === true;
  const health = assessStackHealth(
    fixtureChecked
      ? observation
      : {
          ...observation,
          pinnedObjectPresent: true,
          importRoots: { ...EXPECTED_IMPORT_ROOTS },
        },
  );
  if (fixtureChecked) {
    return health;
  }
  return {
    ...health,
    playable: {
      ready: false,
      diagnostics: ['Playable fixture was not read in this status call.'],
    },
    ready: false,
  };
}

/**
 * @param {string} stdout
 * @returns {'absent' | 'running' | 'complete' | 'failed'}
 */
export function migrationFromJobJson(stdout) {
  if (!stdout.trim()) {
    return 'absent';
  }
  const body = JSON.parse(stdout);
  const succeeded = body.status?.succeeded ?? 0;
  const failed = body.status?.failed ?? 0;
  if (succeeded > 0) return 'complete';
  if (failed > 0) return 'failed';
  if (body.metadata?.name) return 'running';
  return 'absent';
}

/**
 * @param {{ state: 'present', object: object } | { state: 'absent' } | { state: 'unreadable' }} observation
 */
export function migrationStatusFromJobRead(observation) {
  if (observation.state === 'unreadable') {
    return 'unreadable';
  }
  if (observation.state === 'absent') {
    return 'absent';
  }
  return migrationFromJobJson(JSON.stringify(observation.object));
}

/**
 * @param {string} namespace
 * @param {string} stdout
 * @returns {Array<{ namespace: string, name: string, ready: boolean }>}
 */
export function deploymentsFromListJson(namespace, stdout) {
  const body = JSON.parse(stdout);
  return (body.items ?? []).map((item) => {
    const replicas = item.status?.replicas ?? 0;
    const readyReplicas = item.status?.readyReplicas ?? 0;
    return {
      namespace,
      name: item.metadata.name,
      ready: replicas > 0 && readyReplicas >= replicas,
    };
  });
}

/**
 * @param {string} stdout
 */
/**
 * @param {string} text
 * @returns {{ world: string, rule: string, start: string } | null}
 */
export function importRootsFromBootstrapLog(text) {
  try {
    const body = JSON.parse(text);
    if (
      body?.ok === true &&
      body.match === 'yes' &&
      body.campaignCreated === false &&
      body.catalogue === false &&
      body.openingCandidate === false &&
      [body.worldRootHash, body.ruleRootHash, body.startRootHash].every(
        (hash) => typeof hash === 'string' && /^[0-9a-f]{64}$/.test(hash),
      )
    ) {
      return {
        world: body.worldRootHash,
        rule: body.ruleRootHash,
        start: body.startRootHash,
      };
    }
  } catch {
    /* Historical human-readable fixture receipts remain parseable. */
  }
  const match = text.match(
    /content-bootstrap (?:importer|reader) world=([0-9a-f]{64}) rule=([0-9a-f]{64}) start=([0-9a-f]{64})/,
  );
  if (!match) return null;
  return { world: match[1], rule: match[2], start: match[3] };
}

export function nodesReadyFromListJson(stdout) {
  const body = JSON.parse(stdout);
  const items = body.items ?? [];
  if (items.length === 0) return false;
  return items.every((node) =>
    (node.status?.conditions ?? []).some(
      (condition) => condition.type === 'Ready' && condition.status === 'True',
    ),
  );
}

/**
 * @param {(argv: string[]) => { status: number | null, stdout?: string, stderr?: string }} runner
 */
export function readLiveStatusObservation(runner) {
  const contextArgs = ['kubectl', '--context', CONTEXT_NAME];
  const nodes = runner([...contextArgs, 'get', 'nodes', '-o', 'json']);
  const platformRun = (command, args) => {
    const result = runner([command, ...args]);
    return {
      ok: result.status === 0,
      status: result.status,
      stdout: result.stdout ?? '',
      stderr: result.stderr ?? '',
      timedOut: false,
      missing: false,
    };
  };
  const migrationObservation = readPlatformObject(
    {
      profileId: 'release',
      resource: 'job',
      name: 'game-migrate',
      namespace: 'lab-edge',
    },
    { run: platformRun },
  );
  const migration = migrationStatusFromJobRead(migrationObservation);
  /** @type {Array<{ namespace: string, name: string, ready: boolean }>} */
  const deployments = [];
  for (const namespace of ['lab-edge', 'lab-authority', 'lab-workers']) {
    const listed = runner([
      ...contextArgs,
      '-n',
      namespace,
      'get',
      'deploy',
      '-o',
      'json',
    ]);
    if (listed.status === 0 && listed.stdout) {
      deployments.push(...deploymentsFromListJson(namespace, listed.stdout));
    }
  }
  const fixtureLog = runner([
    ...contextArgs,
    '-n',
    'lab-edge',
    'logs',
    'job/release-fixture-reader',
    '--tail=40',
  ]);
  const fixtureStdout = fixtureLog.status === 0 ? fixtureLog.stdout : '';
  const importRoots =
    fixtureStdout && fixtureStdout.trim()
      ? importRootsFromBootstrapLog(fixtureStdout)
      : null;
  return {
    context: CONTEXT_NAME,
    apiServerAddress: '127.0.0.1',
    nodesReady:
      nodes.status === 0 && nodes.stdout
        ? nodesReadyFromListJson(nodes.stdout)
        : false,
    memAvailableKib: null,
    durations: {},
    migration,
    deployments,
    pinnedObjectPresent: importRoots !== null,
    importRoots,
    repeatStart: false,
    fixtureChecked: true,
  };
}

function defaultRunner(argv) {
  const result = spawnSync(argv[0], argv.slice(1), {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
    env: process.env,
  });
  return {
    status: result.status,
    stdout: result.stdout ?? '',
    stderr: result.stderr ?? '',
  };
}

/**
 * @param {string[]} argv
 * @param {{
 *   runner?: typeof defaultRunner,
 *   collectProbes?: typeof collectDefaultProbes,
 *   operationDeps?: object,
 * }} [deps]
 */
export async function runStackCliArgv(argv, deps = {}) {
  if (argv[0] === 'up' || argv[0] === 'reset') {
    console.error(
      `Refusing stack ${argv[0]}: the legacy release stack is retired; use docs/runbooks/release/deploy.md.`,
    );
    return { exitCode: 2 };
  }
  const runner = deps.runner ?? defaultRunner;
  const collectProbes = deps.collectProbes ?? collectDefaultProbes;
  const spawn = deps.spawnSync ?? spawnSync;
  if (argv[0] === 'down' && deps.runner === undefined) {
    // Real down: re-execute under the shared release edge lock (acquired before any observation).
    const locked = spawn(
      'bash',
      [
        EDGE_LOCK_SCRIPT,
        '--',
        process.execPath,
        fileURLToPath(import.meta.url),
        'down-under-lock',
        ...argv.slice(1),
      ],
      { stdio: 'inherit' },
    );
    return { exitCode: locked.error ? 1 : (locked.status ?? 1) };
  }
  if (argv[0] === 'down-under-lock') {
    // The internal argv is not an authorization grant: require the inherited FD 9 to be the held lock.
    const verified = spawn('bash', [EDGE_LOCK_SCRIPT, '--verify-fd9'], {
      stdio: [
        'ignore',
        'pipe',
        'pipe',
        'ignore',
        'ignore',
        'ignore',
        'ignore',
        'ignore',
        'ignore',
        9,
      ],
    });
    if (verified.error || verified.status !== 0) {
      console.error(
        'stack down refused: release edge lock is not held by this process.',
      );
      return { exitCode: 1 };
    }
    argv = ['down', ...argv.slice(1)];
  }
  const command = argv[0];
  if (command === 'status') {
    const observation = readLiveStatusObservation(runner);
    const report = reportStackStatus(observation, {
      fixtureChecked: observation.fixtureChecked === true,
    });
    console.log(JSON.stringify(report, null, 2));
    return { exitCode: 0 };
  }
  if (command === 'down') {
    const probes = await collectProbes();
    const clusterPresent = probes.ownedClusterExists === true;
    const observation = {
      clusterPresent,
      migration: /** @type {'absent'} */ ('absent'),
      importRoots: null,
    };
    const runBody = () =>
      runPlannedCommand(
        'down',
        {
          probes,
          observation,
          confirmation: argv[1],
        },
        runner,
      );
    const result = runTrackedEntrypoint(
      'stack.down',
      () => {
        const planned = runBody();
        return {
          exitCode: planned.exitCode ?? (planned.ok ? 0 : 1),
          refused: planned.exitCode === 2,
          planned,
        };
      },
      { repoRoot: REPO_ROOT, ...deps.operationDeps },
    ).planned;
    for (const message of result.messages ?? []) {
      console.error(message);
    }
    if (result.ok) {
      for (const ranArgv of result.ran ?? []) {
        console.log(ranArgv.join(' '));
      }
    }
    return { exitCode: result.exitCode ?? (result.ok ? 0 : 1) };
  }
  console.error('Usage: stack.mjs status|down');
  return { exitCode: 2 };
}

const modulePath = fileURLToPath(import.meta.url);
const invokedAsScript =
  process.argv[1] !== undefined && resolve(process.argv[1]) === modulePath;
if (invokedAsScript) {
  process.exitCode = (await runStackCliArgv(process.argv.slice(2))).exitCode;
}
