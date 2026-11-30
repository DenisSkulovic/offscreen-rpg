import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';

const smokeDir = dirname(dirname(fileURLToPath(import.meta.url)));
const setupPath = join(smokeDir, 'setup.sh');

/** @typedef {'ok' | 'unreadable' | 'foreign'} ContextMode */
/** @typedef {'absent' | 'owned' | 'foreign' | 'error' | 'malformed' | 'noitems'} RouteListMode */

const route = (namespace, name, parentNamespace = 'lab-edge') => ({
  metadata: { namespace, name },
  spec: { parentRefs: [{ name: 'lab-edge', namespace: parentNamespace }] },
});

/**
 * Confined PATH: only stubs plus an explicit list of harmless tools, so no real kubectl/kind/docker is reachable.
 * @param {{ contextMode?: ContextMode, routeList?: RouteListMode, clusterPresent?: boolean, flockBusy?: boolean }} [options]
 */
function stubEnv({ contextMode = 'ok', routeList = 'absent', clusterPresent = true, flockBusy = false } = {}) {
  const root = mkdtempSync(join(tmpdir(), 'gateway-setup-guard-'));
  const binDir = join(root, 'stubs');
  const toolDir = join(root, 'tools');
  mkdirSync(binDir);
  mkdirSync(toolDir);
  for (const name of ['bash', 'dirname', 'id', 'stat', 'mkdir', 'mktemp', 'cat', 'rm', 'env', 'flock', 'grep', 'sed', 'awk', 'sort', 'tr', 'seq', 'sleep', 'head', 'basename']) {
    for (const dir of ['/usr/bin', '/bin']) {
      if (existsSync(join(dir, name))) {
        symlinkSync(join(dir, name), join(toolDir, name));
        break;
      }
    }
  }
  symlinkSync(process.execPath, join(toolDir, 'node'));
  const home = join(root, 'home');
  mkdirSync(home);
  const callLog = join(root, 'calls');
  writeFileSync(callLog, '', 'utf8');
  const writeStub = (name, body) => {
    const path = join(binDir, name);
    writeFileSync(path, body, 'utf8');
    chmodSync(path, 0o755);
  };

  if (flockBusy) writeStub('flock', '#!/usr/bin/env bash\nexit 1\n');

  writeStub(
    'kind',
    `#!/usr/bin/env bash
set -euo pipefail
echo "kind $*" >> "${callLog}"
if [[ "\${1:-}" == "get" && "\${2:-}" == "clusters" ]]; then
  ${clusterPresent ? 'echo offscreen-release' : 'echo other-cluster'}
  exit 0
fi
echo "unexpected kind: $*" >&2
exit 2
`,
  );

  writeStub(
    'docker',
    `#!/usr/bin/env bash
set -euo pipefail
echo "docker $*" >> "${callLog}"
if [[ "\${1:-}" == "image" && "\${2:-}" == "inspect" ]]; then
  echo "python:3.12-alpine@sha256:c5ba3deef00c7758561a0f03c26f44f10589263d40e732b8748e0d1f38f6dd89"
  exit 0
fi
echo "unexpected docker: $*" >&2
exit 2
`,
  );

  const contextBlock =
    contextMode === 'unreadable'
      ? `exit 1`
      : contextMode === 'foreign'
        ? `echo kind-other-cluster
  exit 0`
        : `echo kind-offscreen-release
  exit 0`;

  const owned = route('lab-edge', 'lab-edge-routes');
  const listBody = {
    absent: `exit 0`,
    owned: `echo '${JSON.stringify({ items: [owned] })}'; exit 0`,
    foreign: `echo '${JSON.stringify({ items: [owned, route('lab-edge', 'game-edge-routes')] })}'; exit 0`,
    error: `echo "connection refused" >&2; exit 1`,
    malformed: `echo '{not json'; exit 0`,
    noitems: `echo '{}'; exit 0`,
  }[routeList];

  writeStub(
    'kubectl',
    `#!/usr/bin/env bash
set -euo pipefail
echo "kubectl $*" >> "${callLog}"
joined="$*"
if [[ "\${1:-}" == "--context" && "\${3:-}" == "config" && "\${4:-}" == "get-contexts" ]]; then
  ${contextBlock}
fi
if [[ "\${1:-}" == "config" && "\${2:-}" == "get-contexts" ]]; then
  ${contextBlock}
fi
if [[ "$joined" == *"get gateway lab-edge"* ]]; then exit 0; fi
if [[ "$joined" == *"get httproute -A"* ]]; then ${listBody}; fi
if [[ "$joined" == *" delete "* ]]; then exit 0; fi
if [[ "$joined" == *" apply "* || "$joined" == *" apply -f"* ]]; then exit 0; fi
if [[ "$joined" == *" create "* ]]; then exit 0; fi
if [[ "$joined" == *"wait --for=condition=Available"* ]]; then exit 0; fi
if [[ "$joined" == *"get httproute lab-edge-routes"* ]]; then
  echo True
  exit 0
fi
echo "unexpected kubectl: $*" >&2
exit 2
`,
  );

  return {
    callLog,
    home,
    env: { PATH: `${binDir}:${toolDir}`, HOME: home },
    calls: () => readFileSync(callLog, 'utf8').split('\n').filter(Boolean),
  };
}

function runSetup(options = {}, args = []) {
  const stub = stubEnv(options);
  const result = spawnSync('bash', [setupPath, ...args], { encoding: 'utf8', env: stub.env });
  return { ...stub, result };
}

const mutating = (calls) => calls.filter((c) => / (apply|delete|create) /.test(c) || /\bapply -f\b/.test(c));

test('setup.sh refuses an attached overlapping route (game-edge-routes) and mutates nothing', () => {
  const { result, calls } = runSetup({ routeList: 'foreign' });
  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /Overlapping attached HTTPRoute\(s\): lab-edge\/game-edge-routes/);
  assert.match(result.stderr, /Nothing was deleted/);
  assert.deepEqual(mutating(calls()), []);
});

test('setup.sh refuses an unreadable route list and a malformed list distinctly from explicit absence', () => {
  const unreadable = runSetup({ routeList: 'error' });
  assert.notEqual(unreadable.result.status, 0);
  assert.match(unreadable.result.stderr, /HTTPRoute list is unreadable/);
  assert.deepEqual(mutating(unreadable.calls()), []);

  const malformed = runSetup({ routeList: 'malformed' });
  assert.notEqual(malformed.result.status, 0);
  assert.match(malformed.result.stderr, /HTTPRoute list is malformed/);
  assert.deepEqual(mutating(malformed.calls()), []);

  const noItems = runSetup({ routeList: 'noitems' });
  assert.notEqual(noItems.result.status, 0);
  assert.match(noItems.result.stderr, /no items array/);
});

test('setup.sh treats explicit empty list and own route only as non-overlapping', () => {
  for (const routeList of /** @type {const} */ (['absent', 'owned'])) {
    const { result } = runSetup({ routeList });
    assert.equal(result.status, 0, `${routeList}: ${result.stderr}`);
  }
});

test('setup.sh refuses when kubectl context is unreadable', () => {
  const { result } = runSetup({ contextMode: 'unreadable' });
  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /unreadable or absent/);
});

test('setup.sh refuses when kubectl context is foreign', () => {
  const { result } = runSetup({ contextMode: 'foreign' });
  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /unreadable or absent/);
});

test('setup.sh stub run applies smoke manifests only, not platform gateway.yaml', () => {
  const { result, calls } = runSetup();
  assert.equal(result.status, 0, result.stderr);
  const applied = calls().filter((c) => / apply /.test(c)).join('\n');
  assert.match(applied, /backends\.yaml/);
  assert.match(applied, /routes\.yaml/);
  assert.doesNotMatch(applied, /platform\/gateway\/gateway\.yaml/);
  assert.doesNotMatch(applied, /game-edge/);
  assert.ok(!calls().some((c) => / delete /.test(c)));
});

test('busy shared lock refuses setup and cleanup before any kind/kubectl/docker call', () => {
  for (const args of [[], ['--cleanup']]) {
    const { result, calls } = runSetup({ flockBusy: true }, args);
    assert.notEqual(result.status, 0, args.join(' '));
    assert.match(result.stderr, /another release edge writer holds the lock/);
    assert.deepEqual(calls(), []);
  }
});

test('setup.sh creates the lock file under HOME and takes the lock before the first observation', () => {
  const { result, home, calls } = runSetup();
  assert.equal(result.status, 0, result.stderr);
  assert.ok(existsSync(join(home, '.local/state/offscreen/locks/kind-offscreen-release-edge.lock')));
  assert.match(calls()[0], /^kind get clusters/);
});

test('setup.sh --cleanup deletes only the three owned resources and does not read or delete routes', () => {
  const { result, calls } = runSetup({ routeList: 'foreign' }, ['--cleanup']);
  assert.equal(result.status, 0, result.stderr);
  const deletes = calls().filter((c) => / delete /.test(c));
  assert.equal(deletes.length, 3);
  assert.match(deletes[0], /-n lab-edge delete httproute lab-edge-routes --ignore-not-found$/);
  assert.match(deletes[1], /-n lab-edge delete -f .*\/backends\.yaml --ignore-not-found$/);
  assert.match(deletes[2], /-n lab-edge delete configmap synthetic-backend --ignore-not-found$/);
  assert.ok(deletes.every((c) => !/game-edge|--all|delete namespace|delete crd|delete gateway /i.test(c)));
  assert.ok(!calls().some((c) => /apply|create|docker/.test(c)));
});

test('setup.sh --cleanup is a no-op when the cluster is absent and refuses foreign context', () => {
  const absent = runSetup({ clusterPresent: false }, ['--cleanup']);
  assert.equal(absent.result.status, 0, absent.result.stderr);
  assert.ok(!absent.calls().some((c) => c.startsWith('kubectl')));

  const foreign = runSetup({ contextMode: 'foreign' }, ['--cleanup']);
  assert.notEqual(foreign.result.status, 0);
  assert.ok(!foreign.calls().some((c) => / delete /.test(c)));

  const badArg = runSetup({}, ['--delete-everything']);
  assert.equal(badArg.result.status, 2);
  assert.deepEqual(badArg.calls(), []);
});

test('setup.sh applies only verification smoke manifests', () => {
  const text = readFileSync(setupPath, 'utf8');
  assert.doesNotMatch(text, /environments\/release\/(?!edge-route-lock)/);
  assert.doesNotMatch(text, /game-edge-route\.yaml/);
  assert.doesNotMatch(text, /source .*install\.sh/);
  assert.doesNotMatch(text, /helm upgrade/);
  assert.match(text, /backends\.yaml/);
  assert.match(text, /routes\.yaml/);
});
