#!/usr/bin/env node
// Human-first `pnpm offscreen` adapter over existing operator entrypoints (CLI01).
// Thin routing only: delegated commands keep their own parsers, output and guards.
import { spawnSync } from 'node:child_process';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parsePlatformServiceSelection } from '../../infra/environments/platform-plan.mjs';
import { readKindProfile } from '../../infra/clusters/kind/manager/config.mjs';
import { HELP } from './offscreen-help.mjs';
import { observeAll, renderInventory } from './offscreen-inventory.mjs';
import { runReadOnlyCommand } from '../../infra/clusters/kind/manager/host-probe.mjs';

const MODULE_PATH = fileURLToPath(import.meta.url);
export const REPO_ROOT = resolve(dirname(MODULE_PATH), '../..');
const script = (...parts) => join(REPO_ROOT, ...parts);

export const ENTRYPOINTS = Object.freeze({
  infra: script('infra', 'environments', 'infra-cli.mjs'),
  stack: script('scripts', 'repo-tools', 'stack.mjs'),
  postgres: script('infra', 'platform', 'postgres', 'topology-cli.mjs'),
  verify: script('infra', 'verification', 'verify.mjs'),
});

const PROFILES = ['release'];

const isHelp = (t) => t === '--help' || t === '-h';

function refuse(deps, message, group) {
  deps.writeError(`${message}\n\n${HELP[group] ?? HELP.root}`);
  return { exitCode: 2 };
}

/** Split argv into positionals and own options; returns { error } on bad input. */
function scan(args, valueOptions, flagOptions) {
  const positional = [];
  const options = {};
  for (let i = 0; i < args.length; i += 1) {
    const t = args[i];
    if (flagOptions.includes(t)) {
      if (t in options) return { error: `duplicate option: ${t}` };
      options[t] = true;
    } else if (valueOptions.includes(t)) {
      if (t in options) return { error: `duplicate option: ${t}` };
      const v = args[i + 1];
      if (v === undefined || v.startsWith('-'))
        return { error: `${t} requires a value` };
      options[t] = v;
      i += 1;
    } else if (t.startsWith('-')) {
      return { error: `unsupported option: ${t}` };
    } else {
      positional.push(t);
    }
  }
  return { positional, options };
}

function delegate(deps, entry, args) {
  const result = deps.run(process.execPath, [entry, ...args], {
    cwd: REPO_ROOT,
    stdio: 'inherit',
  });
  if (result.error) {
    deps.writeError(
      `failed to launch child command: ${result.error.message}\n`,
    );
    return { exitCode: 1 };
  }
  if (result.signal) {
    deps.writeError(`child command terminated by signal ${result.signal}\n`);
    return { exitCode: 1 };
  }
  return { exitCode: result.status ?? 1 };
}

// ---------------------------------------------------------------- release status

/** The parsed `stack status` report, or null when it failed or lacks the three levels. */
function readStatusReport(deps) {
  const r = deps.run(process.execPath, [ENTRYPOINTS.stack, 'status'], {
    cwd: REPO_ROOT,
    encoding: 'utf8',
    stdio: ['inherit', 'pipe', 'ignore'],
  });
  if (r.error || r.signal || r.status !== 0) return null;
  try {
    const report = JSON.parse(r.stdout);
    const hasLevels = ['cluster', 'service', 'playable'].every(
      (k) => typeof report?.[k]?.ready === 'boolean',
    );
    return hasLevels ? report : null;
  } catch {
    return null;
  }
}

function releaseStatus(deps, json) {
  if (json) return delegate(deps, ENTRYPOINTS.stack, ['status']);
  const report = readStatusReport(deps);
  if (!report) {
    deps.writeError(
      'release status: UNKNOWN (status report failed or was malformed). Details: pnpm stack:status\n',
    );
    return { exitCode: 1 };
  }
  deps.write(`cluster   ${report.cluster.ready ? 'READY' : 'NOT READY'}\n`);
  deps.write(`service   ${report.service.ready ? 'READY' : 'NOT READY'}\n`);
  deps.write(
    `playable  ${report.playable.ready ? 'READY' : 'NOT READY (NOT QUALIFIED; fixture not checked by status)'}\n`,
  );
  deps.write('Details: pnpm stack:status\n');
  return { exitCode: 0 };
}

function runStatus(rest, deps, group) {
  const s = scan(rest, [], ['--json']);
  if (s.error || s.positional.length)
    return refuse(deps, s.error ?? 'unexpected arguments', group);
  return renderInventory(
    observeAll(PROFILES, deps),
    deps,
    Boolean(s.options['--json']),
  );
}

function runCluster(rest, deps, group) {
  const [verb, ...more] = rest;
  if (verb === 'start') {
    return refuse(deps, 'cluster start is not supported', group);
  }
  const s = scan(more, [], ['--json']);
  if (s.error) return refuse(deps, s.error, group);
  const json = Boolean(s.options['--json']);
  if (verb === 'list' && s.positional.length === 0) {
    return renderInventory(observeAll(PROFILES, deps), deps, json);
  }
  if (verb === 'status' && s.positional.length <= 1) {
    const env = s.positional[0];
    if (env !== undefined && !PROFILES.includes(env))
      return refuse(deps, `unknown profile: ${env}`, group);
    return renderInventory(
      observeAll(env ? [env] : PROFILES, deps),
      deps,
      json,
    );
  }
  return refuse(deps, 'invalid cluster command', group);
}

function runPlatform(rest, deps, group) {
  const s = scan(rest, ['--services'], ['--json']);
  if (s.error) return refuse(deps, s.error, group);
  const [verb, env] = s.positional;
  if (verb === 'plan' || verb === 'up') {
    return refuse(deps, `platform ${verb} is not supported`, group);
  }
  if (verb !== 'status' || s.positional.length !== 2) {
    return refuse(deps, 'usage: platform status <env>', group);
  }
  if (!PROFILES.includes(env))
    return refuse(deps, `unknown profile: ${env}`, group);
  const services = s.options['--services'] ?? 'core';
  const sel = parsePlatformServiceSelection(env, services);
  if (!sel.ok)
    return refuse(deps, `invalid --services: ${sel.refusal.message}`, group);
  return delegate(deps, ENTRYPOINTS.infra, [
    verb,
    '--env',
    env,
    '--services',
    services,
    s.options['--json'] ? '--json' : '--human',
  ]);
}

function runRelease(rest, deps, group) {
  const s = scan(rest, [], ['--json']);
  if (s.error) return refuse(deps, s.error, group);
  const [verb] = s.positional;
  if (verb === 'up') {
    return refuse(
      deps,
      'release up is retired; use docs/runbooks/release/deploy.md.',
      group,
    );
  }
  if (s.positional.length !== 1 || !['status', 'down'].includes(verb)) {
    return refuse(deps, 'usage: release <status|down>', group);
  }
  if (s.options['--json'] && verb !== 'status')
    return refuse(deps, '--json is only supported by release status', group);
  return verb === 'status'
    ? releaseStatus(deps, Boolean(s.options['--json']))
    : delegate(deps, ENTRYPOINTS.stack, [verb]);
}

function runPostgres(rest, deps, group) {
  if (!['plan', 'ensure', 'status'].includes(rest[0]))
    return refuse(
      deps,
      'usage: postgres <plan|ensure|status> --env ...',
      group,
    );
  if (!rest.includes('--env'))
    return refuse(deps, 'postgres requires an explicit --env target', group);
  return delegate(deps, ENTRYPOINTS.postgres, rest);
}

function runVerify(rest, deps, group) {
  if (!rest.includes('--suite'))
    return refuse(deps, 'verify requires --suite', group);
  return delegate(deps, ENTRYPOINTS.verify, rest);
}

const GROUP_HANDLERS = {
  status: runStatus,
  cluster: runCluster,
  platform: runPlatform,
  release: runRelease,
  postgres: runPostgres,
  verify: runVerify,
};

/** Answers help requests and unknown groups; returns null when the group should run. */
function answerHelpOrRefuse(group, rest, deps) {
  if (group === undefined) {
    deps.write(HELP.root);
    return { exitCode: 0 };
  }
  if (isHelp(group)) {
    if (rest.length > 0)
      return refuse(deps, 'unexpected arguments after --help');
    deps.write(HELP.root);
    return { exitCode: 0 };
  }
  if (!Object.hasOwn(GROUP_HANDLERS, group)) {
    return refuse(deps, `unknown command: ${group}`);
  }
  if (rest.some(isHelp)) {
    if (rest.filter(isHelp).length > 1)
      return refuse(deps, 'duplicate option: --help', group);
    deps.write(HELP[group]);
    return { exitCode: 0 };
  }
  return null;
}

export function runOffscreenCli(argv, injected = {}) {
  const deps = {
    run: spawnSync,
    probe: runReadOnlyCommand,
    readProfile: readKindProfile,
    write: (s) => process.stdout.write(s),
    writeError: (s) => process.stderr.write(s),
    ...injected,
  };
  const [group, ...rest] = argv;
  return (
    answerHelpOrRefuse(group, rest, deps) ??
    GROUP_HANDLERS[group](rest, deps, group)
  );
}

if (process.argv[1] && resolve(process.argv[1]) === MODULE_PATH) {
  process.exitCode = runOffscreenCli(process.argv.slice(2)).exitCode;
}
