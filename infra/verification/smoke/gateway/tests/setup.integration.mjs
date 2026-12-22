import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';

const smokeDir = dirname(dirname(fileURLToPath(import.meta.url)));
const setupPath = join(smokeDir, 'setup.sh');

/** @typedef {'ok' | 'unreadable' | 'foreign'} ContextMode */
/** @typedef {'absent' | 'owned' | 'foreign' | 'error' | 'malformed' | 'noitems' | 'blank'} RouteListMode */
/** @typedef {'none' | 'owned' | 'foreignLabel' | 'foreignProjection' | 'unreadable' | 'malformed'} ObjectMode */

const route = (namespace, name, parentNamespace = 'lab-edge') => ({
  metadata: { namespace, name },
  spec: { parentRefs: [{ name: 'lab-edge', namespace: parentNamespace }] },
});

const DIGEST =
  'python:3.12-alpine@sha256:c5ba3deef00c7758561a0f03c26f44f10589263d40e732b8748e0d1f38f6dd89';
const meta = (name, labelled = true) => ({
  name,
  namespace: 'lab-edge',
  labels: labelled ? { 'offscreen.rpg/lab': 'disposable' } : {},
});
const deployment = (name, role) => ({
  metadata: meta(name),
  spec: {
    selector: { matchLabels: { app: name } },
    template: {
      metadata: { labels: { app: name } },
      spec: {
        containers: [
          { name: role, image: DIGEST, env: [{ name: 'ROLE', value: role }] },
        ],
      },
    },
  },
});
const service = (name) => ({
  metadata: meta(name),
  spec: { selector: { app: name }, ports: [{ port: 8080 }] },
});
const ownedObjects = () => ({
  'httproute/lab-edge-routes': {
    metadata: meta('lab-edge-routes'),
    spec: {
      parentRefs: [{ name: 'lab-edge', namespace: 'lab-edge' }],
      rules: [
        {
          backendRefs: [{ name: 'synthetic-api' }, { name: 'absent-backend' }],
        },
      ],
    },
  },
  'deployment/synthetic-web': deployment('synthetic-web', 'web'),
  'deployment/synthetic-api': deployment('synthetic-api', 'api'),
  'service/synthetic-web': service('synthetic-web'),
  'service/synthetic-api': service('synthetic-api'),
  'service/absent-backend': service('absent-backend'),
  'configmap/synthetic-backend': {
    metadata: meta('synthetic-backend'),
    data: { 'server.py': 'x' },
  },
});

/**
 * Confined PATH: only stubs plus an explicit list of harmless tools, so no real kubectl/kind/docker is reachable.
 * @param {{ contextMode?: ContextMode, routeList?: RouteListMode, clusterPresent?: boolean, flockBusy?: boolean, objects?: ObjectMode }} [options]
 */
function stubEnv({
  contextMode = 'ok',
  routeList = 'absent',
  clusterPresent = true,
  flockBusy = false,
  objects = 'none',
} = {}) {
  const root = mkdtempSync(join(tmpdir(), 'gateway-setup-guard-'));
  const binDir = join(root, 'stubs');
  const toolDir = join(root, 'tools');
  mkdirSync(binDir);
  mkdirSync(toolDir);
  for (const name of [
    'bash',
    'dirname',
    'id',
    'stat',
    'mkdir',
    'mktemp',
    'cat',
    'rm',
    'env',
    'flock',
    'grep',
    'sed',
    'awk',
    'sort',
    'tr',
    'seq',
    'sleep',
    'head',
    'basename',
  ]) {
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
    absent: `echo '{"items":[]}'; exit 0`,
    blank: `exit 0`,
    owned: `echo '${JSON.stringify({ items: [owned] })}'; exit 0`,
    foreign: `echo '${JSON.stringify({ items: [owned, route('lab-edge', 'game-edge-routes')] })}'; exit 0`,
    error: `echo "connection refused" >&2; exit 1`,
    malformed: `echo '{not json'; exit 0`,
    noitems: `echo '{}'; exit 0`,
  }[routeList];

  const objs = ownedObjects();
  if (objects === 'foreignLabel')
    objs['deployment/synthetic-web'].metadata.labels = {};
  if (objects === 'foreignProjection')
    objs['service/synthetic-api'].spec.selector = { app: 'game-api' };
  const objectDir = join(root, 'objects');
  mkdirSync(objectDir);
  for (const [key, value] of Object.entries(objs)) {
    if (objects === 'none') continue;
    const text =
      objects === 'malformed' && key === 'configmap/synthetic-backend'
        ? '{nope'
        : JSON.stringify(value);
    writeFileSync(join(objectDir, key.replace('/', '.')), text, 'utf8');
  }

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
re=' get (httproute|deployment|service|configmap) ([a-z-]+) --ignore-not-found -o json$'
if [[ "$joined" =~ $re ]]; then
  ${objects === 'unreadable' ? 'echo "forbidden" >&2; exit 1' : `f="${objectDir}/\${BASH_REMATCH[1]}.\${BASH_REMATCH[2]}"; if [[ -f "$f" ]]; then cat "$f"; fi; exit 0`}
fi
if [[ "$joined" == *" label --local "* ]]; then exit 0; fi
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
  const result = spawnSync('bash', [setupPath, ...args], {
    encoding: 'utf8',
    env: stub.env,
  });
  return { ...stub, result };
}

const mutating = (calls) =>
  calls.filter(
    (c) => / (apply|delete|create) /.test(c) || /\bapply -f\b/.test(c),
  );

test('setup.sh refuses an attached overlapping route (game-edge-routes) and mutates nothing', () => {
  const { result, calls } = runSetup({ routeList: 'foreign' });
  assert.notEqual(result.status, 0);
  assert.match(
    result.stderr,
    /Overlapping attached HTTPRoute\(s\): lab-edge\/game-edge-routes/,
  );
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

  const blank = runSetup({ routeList: 'blank' });
  assert.notEqual(blank.result.status, 0);
  assert.match(blank.result.stderr, /HTTPRoute list is malformed/);
  assert.deepEqual(mutating(blank.calls()), []);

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
  const applied = calls()
    .filter((c) => / apply /.test(c))
    .join('\n');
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
  assert.ok(
    existsSync(
      join(
        home,
        '.local/state/offscreen/locks/kind-offscreen-release-edge.lock',
      ),
    ),
  );
  assert.match(calls()[0], /^kind get clusters/);
});

const deletes = (calls) => calls.filter((c) => / delete /.test(c));

test('setup.sh --cleanup deletes exactly the named, verified owned objects by name', () => {
  const { result, calls } = runSetup({ objects: 'owned' }, ['--cleanup']);
  assert.equal(result.status, 0, result.stderr);
  const del = deletes(calls()).map((c) =>
    c.replace(/^kubectl --context \S+ /, ''),
  );
  assert.deepEqual(del, [
    '-n lab-edge delete httproute lab-edge-routes --ignore-not-found',
    '-n lab-edge delete deployment synthetic-web --ignore-not-found',
    '-n lab-edge delete deployment synthetic-api --ignore-not-found',
    '-n lab-edge delete service synthetic-web --ignore-not-found',
    '-n lab-edge delete service synthetic-api --ignore-not-found',
    '-n lab-edge delete service absent-backend --ignore-not-found',
    '-n lab-edge delete configmap synthetic-backend --ignore-not-found',
  ]);
  assert.ok(!calls().some((c) => /apply|create|docker/.test(c)));
});

test('setup.sh --cleanup with nothing present deletes nothing', () => {
  const { result, calls } = runSetup({ objects: 'none' }, ['--cleanup']);
  assert.equal(result.status, 0, result.stderr);
  assert.deepEqual(deletes(calls()), []);
});

test('setup.sh --cleanup and setup delete nothing for unreadable, malformed, overlapping or foreign-owned state', () => {
  const cases = [
    { routeList: 'error', objects: 'owned' },
    { routeList: 'blank', objects: 'owned' },
    { routeList: 'malformed', objects: 'owned' },
    { routeList: 'noitems', objects: 'owned' },
    { routeList: 'foreign', objects: 'owned' },
    { routeList: 'absent', objects: 'unreadable' },
    { routeList: 'absent', objects: 'malformed' },
    { routeList: 'absent', objects: 'foreignLabel' },
    { routeList: 'absent', objects: 'foreignProjection' },
  ];
  for (const options of cases) {
    for (const args of [['--cleanup'], []]) {
      const { result, calls } = runSetup(options, args);
      const label = `${JSON.stringify(options)} ${args.join(' ')}`;
      assert.notEqual(result.status, 0, label);
      assert.match(result.stderr, /Nothing was deleted/, label);
      assert.deepEqual(deletes(calls()), [], label);
      assert.deepEqual(mutating(calls()), [], label);
    }
  }
});

test('setup.sh never deletes via manifest or namespace, even on a fully owned cluster', () => {
  const { calls } = runSetup({ objects: 'owned' }, ['--cleanup']);
  assert.ok(
    deletes(calls()).every(
      (c) =>
        !/ (-f|--filename)\b|--filename=|\bnamespaces?\b|\bns\b|--all|\bcrd\b|\bgateway\b|game-edge/i.test(
          c,
        ),
    ),
  );
  const text = readFileSync(setupPath, 'utf8');
  assert.doesNotMatch(
    text,
    /delete[^\n]*(\s-f\b|--filename|namespace|\bns\b|--all)/i,
  );
  const backends = readFileSync(join(smokeDir, 'backends.yaml'), 'utf8');
  assert.doesNotMatch(backends, /^kind:\s*Namespace\s*$/m);
});

test('setup.sh labels the synthetic ConfigMap during owned setup', () => {
  const { result, calls } = runSetup();
  assert.equal(result.status, 0, result.stderr);
  assert.ok(
    calls().some((c) =>
      / label --local .*offscreen\.rpg\/lab=disposable/.test(c),
    ),
  );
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
