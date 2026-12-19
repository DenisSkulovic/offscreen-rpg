#!/usr/bin/env node
import { spawnSync } from 'node:child_process';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import process from 'node:process';
import { runTrackedEntrypoint } from '../../infra/monitoring/operation-entrypoint.mjs';
import { collectDefaultProbes } from './stack-probes.mjs';
import { buildStackPlan } from './stack-lifecycle.mjs';
import { assessStackHealth, EXPECTED_IMPORT_ROOTS } from './stack-health.mjs';
import { readLiveStatusObservation } from './stack-observation.mjs';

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

const RETIRED_COMMANDS = ['up', 'reset'];

/**
 * Real down: re-execute under the shared release edge lock (acquired before any observation).
 * @param {string[]} argv
 * @param {typeof spawnSync} spawn
 */
function reexecuteDownUnderLock(argv, spawn) {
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

/**
 * The internal argv is not an authorization grant: require the inherited FD 9 to be the held lock.
 * @param {typeof spawnSync} spawn
 */
function edgeLockHeld(spawn) {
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
  return !verified.error && verified.status === 0;
}

/**
 * @param {string} command
 * @param {string[]} argv
 * @param {unknown} injectedRunner
 * @param {typeof spawnSync} spawn
 * @returns {{ exitCode: number } | null} a final result, or null when the command may proceed
 */
function guardDown(command, argv, injectedRunner, spawn) {
  if (command === 'down' && injectedRunner === undefined) {
    return reexecuteDownUnderLock(argv, spawn);
  }
  if (command === 'down-under-lock' && !edgeLockHeld(spawn)) {
    console.error(
      'stack down refused: release edge lock is not held by this process.',
    );
    return { exitCode: 1 };
  }
  return null;
}

function runStatus(runner) {
  const observation = readLiveStatusObservation(runner);
  const report = reportStackStatus(observation, {
    fixtureChecked: observation.fixtureChecked === true,
  });
  console.log(JSON.stringify(report, null, 2));
  return { exitCode: 0 };
}

async function runDown(argv, deps, runner) {
  const collectProbes = deps.collectProbes ?? collectDefaultProbes;
  const probes = await collectProbes();
  const observation = {
    clusterPresent: probes.ownedClusterExists === true,
    migration: /** @type {'absent'} */ ('absent'),
    importRoots: null,
  };
  const result = runTrackedEntrypoint(
    'stack.down',
    () => {
      const planned = runPlannedCommand(
        'down',
        { probes, observation, confirmation: argv[1] },
        runner,
      );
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

/**
 * @param {string[]} argv
 * @param {{
 *   runner?: typeof defaultRunner,
 *   collectProbes?: typeof collectDefaultProbes,
 *   operationDeps?: object,
 * }} [deps]
 */
export async function runStackCliArgv(argv, deps = {}) {
  const [command] = argv;
  if (RETIRED_COMMANDS.includes(command)) {
    console.error(
      `Refusing stack ${command}: the legacy release stack is retired; use docs/runbooks/release/deploy.md.`,
    );
    return { exitCode: 2 };
  }
  const runner = deps.runner ?? defaultRunner;
  const spawn = deps.spawnSync ?? spawnSync;
  const guarded = guardDown(command, argv, deps.runner, spawn);
  if (guarded) {
    return guarded;
  }
  if (command === 'status') {
    return runStatus(runner);
  }
  if (command === 'down' || command === 'down-under-lock') {
    return runDown(['down', ...argv.slice(1)], deps, runner);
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
