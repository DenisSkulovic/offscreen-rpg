import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ENTRYPOINTS, REPO_ROOT, runOffscreenCli } from './offscreen.mjs';
import { observeCluster } from './offscreen-inventory.mjs';

const PROFILE = { clusterName: 'kc', contextName: 'kind-kc' };
const row = (name, state, role) => `${name}\t${state}\t${role}`;
const RUNNING = [
  row('kc-control-plane', 'running', 'control-plane'),
  row('kc-worker', 'running', 'worker'),
].join('\n');

/** Fake dependencies recording output and delegated child processes. */
function harness({ docker, kind = 'kc\n', run } = {}) {
  const out = [];
  const err = [];
  const runs = [];
  const deps = {
    readProfile: () => PROFILE,
    probe(command) {
      if (command === 'docker') return docker ?? { ok: true, stdout: RUNNING };
      return { ok: true, stdout: kind };
    },
    run:
      run ??
      ((command, args, options) => {
        runs.push({ command, args, options });
        return { status: 0 };
      }),
    write: (s) => out.push(s),
    writeError: (s) => err.push(s),
  };
  return { deps, out, err, runs };
}
const cli = (argv, options) => {
  const h = harness(options);
  const result = runOffscreenCli(argv, h.deps);
  return { ...h, exitCode: result.exitCode, text: h.out.join('') };
};

test('observation classifies the Docker and Kind inventory', () => {
  const observe = (options) => observeCluster('release', harness(options).deps);
  assert.equal(observe().state, 'RUNNING');
  assert.equal(observe({ kind: '' }).state, 'INCOMPLETE');
  assert.equal(observe({ docker: { ok: false } }).state, 'UNKNOWN');
  assert.equal(
    observe({ docker: { ok: true, stdout: 'bad row' } }).state,
    'UNKNOWN',
  );
  assert.deepEqual(
    [observe({ docker: { ok: true, stdout: '' }, kind: '' }).state],
    ['ABSENT'],
  );
  assert.equal(
    observe({ docker: { ok: true, stdout: '' } }).state,
    'INCOMPLETE',
  );
  const stopped = [
    row('kc-control-plane', 'exited', 'control-plane'),
    row('kc-worker', 'created', 'worker'),
  ].join('\n');
  assert.equal(
    observe({ docker: { ok: true, stdout: stopped } }).state,
    'STOPPED',
  );
  const half = [
    row('kc-control-plane', 'running', 'control-plane'),
    row('kc-worker', 'paused', 'worker'),
  ].join('\n');
  const partial = observe({ docker: { ok: true, stdout: half } });
  assert.deepEqual([partial.state, partial.runningNodes], ['INCOMPLETE', 1]);
  const wrong = row('other', 'running', 'worker');
  assert.equal(
    observe({ docker: { ok: true, stdout: wrong } }).state,
    'INCOMPLETE',
  );
});

test('help and unknown commands', () => {
  assert.match(cli([]).text, /Usage: pnpm offscreen/);
  assert.equal(cli(['--help']).exitCode, 0);
  assert.equal(cli(['--help', 'x']).exitCode, 2);
  assert.match(cli(['status', '--help']).text, /Usage: pnpm offscreen status/);
  const dup = cli(['status', '--help', '-h']);
  assert.equal(dup.exitCode, 2);
  assert.match(dup.err.join(''), /duplicate option: --help/);
  const unknown = cli(['bogus']);
  assert.equal(unknown.exitCode, 2);
  assert.match(unknown.err.join(''), /unknown command: bogus/);
  assert.equal(cli(['root']).exitCode, 2);
  for (const inherited of ['toString', 'constructor', '__proto__']) {
    const refused = cli([inherited]);
    assert.equal(refused.exitCode, 2, inherited);
    assert.match(refused.err.join(''), /unknown command/);
  }
});

test('status renders the inventory as text or JSON', () => {
  const text = cli(['status']);
  assert.equal(text.exitCode, 0);
  assert.match(text.text, /release\s+RUNNING\s+nodes 2\/2\s+context kind-kc/);
  const json = cli(['status', '--json']);
  assert.deepEqual(JSON.parse(json.text).clusters[0].state, 'RUNNING');
  assert.equal(cli(['status'], { kind: '' }).exitCode, 1);
  assert.equal(cli(['status', '--bogus']).exitCode, 2);
  assert.equal(cli(['status', 'extra']).exitCode, 2);
  assert.equal(cli(['status', '--json', '--json']).exitCode, 2);
});

test('cluster list and status', () => {
  assert.equal(cli(['cluster', 'list']).exitCode, 0);
  assert.equal(cli(['cluster', 'status', 'release']).exitCode, 0);
  assert.equal(cli(['cluster', 'status']).exitCode, 0);
  assert.equal(cli(['cluster', 'status', 'other']).exitCode, 2);
  assert.match(cli(['cluster', 'start']).err.join(''), /not supported/);
  assert.match(
    cli(['cluster', 'nope']).err.join(''),
    /invalid cluster command/,
  );
  assert.equal(cli(['cluster', 'list', 'x']).exitCode, 2);
});

test('platform status delegates with a validated selection', () => {
  const ok = cli(['platform', 'status', 'release', '--json']);
  assert.equal(ok.exitCode, 0);
  assert.deepEqual(ok.runs[0].args, [
    ENTRYPOINTS.infra,
    'status',
    '--env',
    'release',
    '--services',
    'core',
    '--json',
  ]);
  assert.equal(ok.runs[0].options.cwd, REPO_ROOT);
  const human = cli(['platform', 'status', 'release', '--services', 'none']);
  assert.deepEqual(human.runs[0].args.slice(-3), [
    '--services',
    'none',
    '--human',
  ]);
  for (const argv of [
    ['platform', 'plan', 'release'],
    ['platform', 'up', 'release'],
    ['platform', 'status'],
    ['platform', 'status', 'other'],
    ['platform', 'status', 'release', '--services', 'no-such-service'],
    ['platform', 'status', 'release', '--services'],
  ]) {
    const refused = cli(argv);
    assert.equal(refused.exitCode, 2, argv.join(' '));
    assert.deepEqual(refused.runs, []);
  }
});

test('release down delegates and release up is retired', () => {
  const down = cli(['release', 'down']);
  assert.deepEqual(down.runs[0].args, [ENTRYPOINTS.stack, 'down']);
  assert.match(cli(['release', 'up']).err.join(''), /retired/);
  assert.match(
    cli(['release', 'down', '--json']).err.join(''),
    /only supported by release status/,
  );
  assert.match(cli(['release']).err.join(''), /usage: release/);
  assert.equal(cli(['release', 'x']).exitCode, 2);
});

test('release status prints the three levels and fails closed on a bad report', () => {
  const report = JSON.stringify({
    cluster: { ready: true },
    service: { ready: true },
    playable: { ready: false },
  });
  const ok = cli(['release', 'status'], {
    run: () => ({ status: 0, stdout: report }),
  });
  assert.equal(ok.exitCode, 0);
  assert.match(ok.text, /cluster\s+READY/);
  assert.match(ok.text, /playable\s+NOT READY \(NOT QUALIFIED/);
  for (const result of [
    { status: 1, stdout: report },
    { status: 0, stdout: 'not json' },
    { status: 0, stdout: '{"cluster":{}}' },
    { error: new Error('x') },
    { signal: 'SIGTERM' },
  ]) {
    const bad = cli(['release', 'status'], { run: () => result });
    assert.equal(bad.exitCode, 1);
    assert.match(bad.err.join(''), /UNKNOWN/);
  }
  const json = cli(['release', 'status', '--json']);
  assert.deepEqual(json.runs[0].args, [ENTRYPOINTS.stack, 'status']);
});

test('postgres and verify need their explicit targets', () => {
  const pg = cli(['postgres', 'plan', '--env', 'release']);
  assert.deepEqual(pg.runs[0].args, [
    ENTRYPOINTS.postgres,
    'plan',
    '--env',
    'release',
  ]);
  assert.match(cli(['postgres', 'plan']).err.join(''), /explicit --env/);
  assert.match(
    cli(['postgres', 'x', '--env', 'a']).err.join(''),
    /usage: postgres/,
  );
  const verify = cli(['verify', '--suite', 's']);
  assert.deepEqual(verify.runs[0].args, [ENTRYPOINTS.verify, '--suite', 's']);
  assert.match(cli(['verify']).err.join(''), /requires --suite/);
});

test('delegation reports launch failures, signals and the child status', () => {
  const run = (result) =>
    cli(['verify', '--suite', 's'], { run: () => result });
  assert.equal(run({ status: 3 }).exitCode, 3);
  assert.equal(run({ status: null }).exitCode, 1);
  assert.match(
    run({ error: new Error('boom') }).err.join(''),
    /failed to launch child command: boom/,
  );
  assert.match(run({ signal: 'SIGINT' }).err.join(''), /signal SIGINT/);
});
