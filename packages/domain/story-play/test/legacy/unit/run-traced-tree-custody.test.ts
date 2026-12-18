import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import {
  chmodSync,
  copyFileSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';

// Custody of test/integration/durable/run-traced-tree.sh, against a stub docker and pnpm in a
// throwaway Git repository. No container, build or database. Sentinel files are empty and never read.

const scriptDir = 'packages/domain/story-play/test/legacy/integration/durable';
const fullId = 'a'.repeat(64);
const scratchDirs: string[] = [];
after(() => {
  for (const dir of scratchDirs) {
    rmSync(dir, { recursive: true, force: true });
  }
});

// Logs every call. `context inspect` answers STUB_HOST|false. `run --cidfile` writes STUB_CID (if
// set) to the file and exits STUB_RUN_EXIT.
const stubDocker = `#!/usr/bin/env bash
echo "docker $*" >>"$STUB_LOG"
case " $* " in
  *" context inspect "*) echo "$STUB_HOST|false" ;;
  *" run "*)
    while [[ $# -gt 0 ]]; do
      if [[ $1 == --cidfile ]]; then
        [[ -z \${STUB_CID:-} ]] || printf %s "$STUB_CID" >"$2"
      fi
      shift
    done
    exit "\${STUB_RUN_EXIT:-0}" ;;
esac
`;
// STUB_DROP_IGNORED names a file to create on the second call, standing in for a build that
// leaves a private path behind.
const stubPnpm = `#!/usr/bin/env bash
echo "pnpm $*" >>"$STUB_LOG"
if [[ -n \${STUB_DROP_IGNORED:-} && $* == *tsc* ]]; then
  mkdir -p "$(dirname "$STUB_DROP_IGNORED")" && : >"$STUB_DROP_IGNORED"
fi
`;

function setup() {
  const dir = mkdtempSync(join(tmpdir(), 'traced-tree-custody-'));
  scratchDirs.push(dir);
  const repo = join(dir, 'repo');
  const bin = join(dir, 'bin');
  mkdirSync(join(repo, scriptDir), { recursive: true });
  mkdirSync(join(repo, 'infra/development'), { recursive: true });
  mkdirSync(join(repo, 'packages/domain/story-play'), { recursive: true });
  mkdirSync(bin);
  const repoRoot = join(process.cwd(), '../../..');
  copyFileSync(
    join(process.cwd(), 'test/legacy/integration/durable/run-traced-tree.sh'),
    join(repo, scriptDir, 'run-traced-tree.sh'),
  );
  copyFileSync(
    join(repoRoot, 'infra/development/docker-identity.mjs'),
    join(repo, 'infra/development/docker-identity.mjs'),
  );
  copyFileSync(join(repoRoot, '.gitignore'), join(repo, '.gitignore'));
  writeFileSync(join(bin, 'docker'), stubDocker);
  writeFileSync(join(bin, 'pnpm'), stubPnpm);
  chmodSync(join(bin, 'docker'), 0o755);
  chmodSync(join(bin, 'pnpm'), 0o755);
  const git = (...args: string[]) =>
    spawnSync(
      'git',
      ['-c', 'user.name=t', '-c', 'user.email=t@example.test', ...args],
      { cwd: repo, encoding: 'utf8' },
    );
  git('init', '-q');
  git('add', '-A');
  git('commit', '-q', '-m', 'fixture');
  const log = join(dir, 'log');
  writeFileSync(log, '');
  const run = (extraEnv: Record<string, string> = {}) =>
    spawnSync('bash', [join(repo, scriptDir, 'run-traced-tree.sh')], {
      encoding: 'utf8',
      env: {
        PATH: `${bin}:${process.env.PATH ?? ''}`,
        HOME: dir,
        DOCKER_CONTEXT: 'local-fixture',
        TEMPORAL_CLI: '/bin/true',
        TRACED_TREE_DOCKER: join(bin, 'docker'),
        STUB_LOG: log,
        STUB_HOST: 'unix:///var/run/docker.sock',
        ...extraEnv,
      },
    });
  const calls = () => readFileSync(log, 'utf8').split('\n').filter(Boolean);
  return { repo, run, calls };
}

const dockerCalls = (calls: string[], verb: string) =>
  calls.filter(
    (line) => line.startsWith('docker') && ` ${line} `.includes(` ${verb} `),
  );

test('a remote engine is refused before anything is built or launched', () => {
  const { run, calls } = setup();
  const result = run({ STUB_HOST: 'tcp://203.0.113.5:2375' });
  assert.equal(result.status, 1);
  assert.match(result.stderr, /not a verified local engine/);
  assert.deepEqual(dockerCalls(calls(), 'run'), []);
  assert.equal(
    calls().some((line) => line.startsWith('pnpm')),
    false,
  );
});

test('the Desktop pipe under a foreign context name is refused', () => {
  const { run, calls } = setup();
  const result = run({
    DOCKER_CONTEXT: 'foreign',
    STUB_HOST: 'npipe:////./pipe/dockerDesktopLinuxEngine',
  });
  assert.equal(result.status, 1);
  assert.match(result.stderr, /not a verified local engine/);
  assert.deepEqual(dockerCalls(calls(), 'run'), []);
});

test('an ambient DOCKER_HOST is refused', () => {
  const { run, calls } = setup();
  const result = run({ DOCKER_HOST: 'tcp://203.0.113.5:2375' });
  assert.equal(result.status, 1);
  assert.match(result.stderr, /DOCKER_HOST is set/);
  assert.deepEqual(calls(), []);
});

test('ignored private runtime paths are refused without a build, and are never read', () => {
  for (const sentinel of [
    'data/sentinel',
    '.offscreen-dev-runtime/sentinel',
    '.offscreen/verification/sentinel',
    'saves/sentinel',
  ]) {
    const { repo, run, calls } = setup();
    mkdirSync(join(repo, sentinel, '..'), { recursive: true });
    writeFileSync(join(repo, sentinel), '');
    const result = run();
    assert.equal(result.status, 1, sentinel);
    assert.match(result.stderr, /could expose private runtime data/);
    assert.equal(
      calls().some((line) => line.startsWith('pnpm')),
      false,
    );
    assert.deepEqual(dockerCalls(calls(), 'run'), []);
  }
});

test('an env file, including a link to one, and an untracked file are refused', () => {
  const link = setup();
  writeFileSync(join(link.repo, 'target'), '');
  spawnSync('ln', ['-s', 'target', '.env.local'], { cwd: link.repo });
  assert.equal(link.run().status, 1);
  const untracked = setup();
  writeFileSync(join(untracked.repo, 'foreign.txt'), '');
  const result = untracked.run();
  assert.equal(result.status, 1);
  assert.match(result.stderr, /not clean and committed/);
});

test('a private path left behind by the build is refused before the mount', () => {
  const { repo, run, calls } = setup();
  const result = run({ STUB_DROP_IGNORED: join(repo, 'data/left-behind') });
  assert.equal(result.status, 1);
  assert.match(result.stderr, /could expose private runtime data/);
  assert.equal(
    calls().some((line) => line.startsWith('pnpm')),
    true,
  );
  assert.deepEqual(dockerCalls(calls(), 'run'), []);
});

test('failed creation records no container ID and removes nothing', () => {
  const { repo, run, calls } = setup();
  mkdirSync(join(repo, 'node_modules'), { recursive: true });
  writeFileSync(join(repo, 'node_modules/allowed'), '');
  const result = run({ STUB_RUN_EXIT: '125' });
  assert.equal(result.status, 125);
  assert.deepEqual(dockerCalls(calls(), 'rm'), []);
  const launch = dockerCalls(calls(), 'run')[0] ?? '';
  assert.ok(
    launch.startsWith('docker --context local-fixture run --rm --cidfile '),
  );
  assert.doesNotMatch(launch, / --name /);
  assert.match(launch, / --network none /);
});

test('the recorded full container ID is the only cleanup target, on the same engine', () => {
  const { run, calls } = setup();
  const result = run({ STUB_CID: fullId, STUB_RUN_EXIT: '1' });
  assert.equal(result.status, 1);
  assert.deepEqual(dockerCalls(calls(), 'rm'), [
    `docker --context local-fixture rm --force ${fullId}`,
  ]);
});

test('a malformed recorded ID is never passed to docker rm', () => {
  for (const bad of [
    'obs-03-traced-tree-1',
    'a'.repeat(12),
    `${fullId}0`,
    'A'.repeat(64),
  ]) {
    const { run, calls } = setup();
    run({ STUB_CID: bad, STUB_RUN_EXIT: '1' });
    assert.deepEqual(dockerCalls(calls(), 'rm'), [], bad);
  }
});
