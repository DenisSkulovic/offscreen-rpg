import assert from 'node:assert/strict';
import {
  chmodSync,
  existsSync,
  mkdtempSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { execPath } from 'node:process';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import {
  API_FOUNDATION_BUILD_TARGET,
  API_FOUNDATION_ROLE_FILTER,
  AGENT_BUILD_TARGET,
  AGENT_ROLE_FILTER,
  fingerprintDevImageContext,
  UNION_ROLE_FILTER,
} from '../image-plan.mjs';

const repoRoot = join(dirname(fileURLToPath(import.meta.url)), '../../../..');
const slotLoader = join(repoRoot, 'infra/images/development/load-dev-slot-image.sh');
const DIGEST = `sha256:${'c'.repeat(64)}`;

function agentFingerprint() {
  const result = fingerprintDevImageContext(repoRoot, {
    roleFilter: AGENT_ROLE_FILTER,
    target: AGENT_BUILD_TARGET,
  });
  assert.equal(result.ok, true, result.reason);
  return result.fingerprint;
}

/**
 * state files: tagged (agent tag present), label, events (every docker/loader call)
 */
function install(root, { existingLabel = null, appearsDuringBuild = false, drift = false, marker = 'AGENT_ROLE_FILTER' } = {}) {
  const bin = join(root, 'bin');
  mkdirSync(bin);
  const events = join(root, 'events.log');
  const tagged = join(root, 'tagged');
  const label = join(root, 'label');
  const fpCalls = join(root, 'fp.calls');
  writeFileSync(events, '');
  writeFileSync(fpCalls, '0');
  if (existingLabel !== null) {
    writeFileSync(tagged, '1');
    writeFileSync(label, existingLabel);
  }
  writeFileSync(
    join(bin, 'node'),
    `#!/bin/bash
if [[ "\${1:-}" == *kind-image-loader.mjs ]]; then
  echo "loader \${*:2}" >> "${events}"
  echo '{"ref":"'"\$3"'","fingerprint":"'"\$4"'","digest":"'"\$5"'","bundleSha256":"${'9'.repeat(64)}","nodes":{}}'
  exit 0
fi
if [[ "\${1:-}" == --input-type=module && "\$*" == *${marker}* ]]; then
  count=\$(($(cat "${fpCalls}") + 1)); echo "\$count" > "${fpCalls}"
  if [[ "${drift}" == true && "\$count" -ge 3 ]]; then printf '%s' "${'d'.repeat(64)}"; exit 0; fi
fi
exec "\${OFFSCREEN_REAL_NODE}" "$@"
`,
  );
  writeFileSync(
    join(bin, 'docker'),
    `#!/bin/bash
echo "docker $*" >> "${events}"
ref=""
for arg in "$@"; do [[ "\$arg" == offscreen-dev-workspace:agent-[0-9a-f]* && "\$arg" != *agent-build-* ]] && ref="\${arg#reference=}"; done
case "$1 $2" in
  "image ls")
    if [[ -f "${tagged}" ]]; then echo "$(sed -n 's/.*reference=\\([^ ]*\\).*/\\1/p' <<<"$*")"; fi
    exit 0 ;;
  "image inspect")
    if [[ "$*" == *offscreen.fingerprint* && "$*" == *-build-* ]]; then cat "${root}/built.label" 2>/dev/null; echo; exit 0; fi
    if [[ "$*" == *offscreen.fingerprint* ]]; then cat "${label}" 2>/dev/null; echo; exit 0; fi
    echo ${DIGEST}; exit 0 ;;
esac
if [[ "$1" == build ]]; then
  if [[ "${appearsDuringBuild}" == true ]]; then echo 1 > "${tagged}"; printf '%s' x > "${label}"; fi
  for a in "$@"; do [[ "\$a" == --label ]] && want=1 || { [[ -n "\${want:-}" ]] && printf '%s' "\${a#offscreen.fingerprint=}" > "${root}/built.label"; want=; }; done
  exit 0
fi
if [[ "$1" == tag ]]; then echo 1 > "${tagged}"; cp "${root}/built.label" "${label}"; exit 0; fi
exit 0
`,
  );
  writeFileSync(join(bin, 'kind'), '#!/bin/bash\necho "kind $*" >> ' + events + '\nexit 0\n');
  for (const f of ['node', 'docker', 'kind']) chmodSync(join(bin, f), 0o755);
  return { bin, events, root };
}

function run(setup, args = ['--agent-artifact', 'dev-2']) {
  return spawnSync('bash', [slotLoader, ...args], {
    cwd: repoRoot,
    encoding: 'utf8',
    env: {
      ...process.env,
      PATH: `${setup.bin}:${process.env.PATH}`,
      OFFSCREEN_REAL_NODE: execPath,
      TMPDIR: setup.root,
    },
  });
}
const log = (setup) => readFileSync(setup.events, 'utf8').split('\n').filter(Boolean);

test('agent fingerprint differs from the union fingerprint and ref is the full hash', () => {
  const union = fingerprintDevImageContext(repoRoot, { roleFilter: UNION_ROLE_FILTER });
  assert.equal(union.ok, true);
  assert.notEqual(union.fingerprint, agentFingerprint());
});

test('cache hit builds nothing, tags nothing and distributes the exact ref once', () => {
  const fp = agentFingerprint();
  const setup = install(mkdtempSync(join(tmpdir(), 'agent-hit-')), { existingLabel: fp });
  const result = run(setup);
  assert.equal(result.status, 0, result.stderr);
  const events = log(setup);
  assert.equal(events.some((e) => e.startsWith('docker build')), false);
  assert.equal(events.some((e) => e.startsWith('docker tag')), false);
  assert.deepEqual(events.filter((e) => e.startsWith('loader')), [
    `loader agent-artifact offscreen-dev-workspace:agent-${fp} ${fp} ${DIGEST}`,
  ]);
  const receipt = JSON.parse(result.stdout);
  assert.deepEqual(Object.keys(receipt).sort(), ['bundleSha256', 'digest', 'fingerprint', 'nodes', 'ref']);
  assert.equal(receipt.ref, `offscreen-dev-workspace:agent-${fp}`);
});

test('cache miss builds target agent-runtime under a temp tag then publishes the exact tag', () => {
  const fp = agentFingerprint();
  const setup = install(mkdtempSync(join(tmpdir(), 'agent-miss-')));
  const result = run(setup);
  assert.equal(result.status, 0, result.stderr);
  const events = log(setup);
  const build = events.filter((e) => e.startsWith('docker build'));
  assert.equal(build.length, 1);
  assert.match(build[0], /--target agent-runtime /);
  assert.match(build[0], /--build-arg AGENT_ROLE_FILTER=@offscreen\/agent-worker\.\.\./);
  assert.match(build[0], new RegExp(`--label offscreen.fingerprint=${fp}`));
  assert.match(build[0], /-t offscreen-dev-workspace:agent-build-\d+-\d+ /);
  const tags = events.filter((e) => e.startsWith('docker tag'));
  assert.equal(tags.length, 1);
  assert.match(tags[0], new RegExp(`offscreen-dev-workspace:agent-${fp}$`));
  assert.equal(events.filter((e) => e.startsWith('loader')).length, 1);
  // no slot alias and no second tag
  assert.equal(events.some((e) => /dev-2-(web|api|authority|worker)/.test(e)), false);
  assert.equal(JSON.parse(result.stdout).fingerprint, fp);
});

test('an existing tag with another fingerprint label is never overwritten or distributed', () => {
  const setup = install(mkdtempSync(join(tmpdir(), 'agent-foreign-')), { existingLabel: 'e'.repeat(64) });
  const result = run(setup);
  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /different fingerprint label/);
  const events = log(setup);
  assert.equal(events.some((e) => /^docker (build|tag|rmi)/.test(e)), false);
  assert.equal(events.some((e) => e.startsWith('loader') || e.startsWith('kind')), false);
  assert.equal(result.stdout, '');
});

test('stale recipe during the build discards only the temp tag and never distributes', () => {
  const setup = install(mkdtempSync(join(tmpdir(), 'agent-drift-')), { drift: true });
  const result = run(setup);
  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /fingerprint changed during docker build|recomputed context differs/);
  const events = log(setup);
  assert.equal(events.some((e) => e.startsWith('docker tag')), false);
  assert.equal(events.some((e) => e.startsWith('loader')), false);
  assert.equal(result.stdout, '');
});

test('a tag that appears during the build is not overwritten', () => {
  const setup = install(mkdtempSync(join(tmpdir(), 'agent-race-')), { appearsDuringBuild: true });
  const result = run(setup);
  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /appeared during build/);
  const events = log(setup);
  assert.equal(events.some((e) => e.startsWith('docker tag')), false);
  assert.equal(events.some((e) => e.startsWith('loader')), false);
});

test('only the exact internal mode is accepted and nothing runs for malformed requests', () => {
  for (const args of [
    ['--agent-artifact'],
    ['--agent-artifact', 'dev-0'],
    ['--agent-artifact', 'web'],
    ['--agent-artifact', 'dev-2', 'extra'],
    ['--agent-artifact', 'dev-2', 'offscreen-dev-workspace:agent-x'],
  ]) {
    const setup = install(mkdtempSync(join(tmpdir(), 'agent-args-')));
    const result = run(setup, args);
    assert.notEqual(result.status, 0, args.join(' '));
    assert.deepEqual(log(setup), [], args.join(' '));
  }
});

test('default union image path is unchanged: same filter, canonical ref and no target', () => {
  const build = readFileSync(join(repoRoot, 'infra/images/development/build.sh'), 'utf8');
  const start = build.indexOf('ensureDevArtifact() {');
  const end = build.indexOf('# Full context hash for the optional agent');
  const union = build.slice(start, end);
  assert.match(union, /offscreen-dev-workspace:union-\$\{fingerprint:0:16\}/);
  assert.doesNotMatch(union, /--target|agent/);
  const loader = readFileSync(slotLoader, 'utf8');
  assert.match(loader, /\^offscreen-dev-workspace:dev-\[1-9\]\[0-9\]\*-\(web\|api\|authority\|worker\)\$/);
  assert.equal(existsSync(slotLoader), true);
});

// ---- API foundation artifact route (same fake toolchain, fixed arity) ----
function apiFingerprint() {
  const result = fingerprintDevImageContext(repoRoot, {
    roleFilter: API_FOUNDATION_ROLE_FILTER,
    target: API_FOUNDATION_BUILD_TARGET,
  });
  assert.equal(result.ok, true, result.reason);
  return result.fingerprint;
}
const installApi = (prefix, options = {}) =>
  install(mkdtempSync(join(tmpdir(), prefix)), { ...options, marker: 'API_FOUNDATION_ROLE_FILTER' });
const runApi = (setup, args = ['--api-foundation-artifact', 'dev-2']) => run(setup, args);

test('api fingerprint differs from agent and union fingerprints', () => {
  assert.notEqual(apiFingerprint(), agentFingerprint());
  assert.notEqual(
    apiFingerprint(),
    fingerprintDevImageContext(repoRoot, { roleFilter: UNION_ROLE_FILTER }).fingerprint,
  );
});

test('api cache hit builds nothing, tags nothing and invokes the fixed loader command once', () => {
  const fp = apiFingerprint();
  const setup = installApi('api-hit-', { existingLabel: fp });
  const result = runApi(setup);
  assert.equal(result.status, 0, result.stderr);
  const events = log(setup);
  assert.equal(events.some((e) => e.startsWith('docker build') || e.startsWith('docker tag')), false);
  assert.deepEqual(events.filter((e) => e.startsWith('loader')), [
    `loader api-foundation-artifact offscreen-dev-workspace:api-foundation-${fp} ${fp} ${DIGEST}`,
  ]);
  assert.equal(JSON.parse(result.stdout).ref, `offscreen-dev-workspace:api-foundation-${fp}`);
});

test('api cache miss builds api-foundation-runtime under a temp tag then publishes the canonical tag', () => {
  const fp = apiFingerprint();
  const setup = installApi('api-miss-');
  const result = runApi(setup);
  assert.equal(result.status, 0, result.stderr);
  const events = log(setup);
  const build = events.filter((e) => e.startsWith('docker build'));
  assert.equal(build.length, 1);
  assert.match(build[0], /--target api-foundation-runtime /);
  assert.match(build[0], /--build-arg API_FOUNDATION_ROLE_FILTER=@offscreen\/api\.\.\./);
  assert.match(build[0], new RegExp(`--label offscreen.fingerprint=${fp}`));
  assert.match(build[0], /-t offscreen-dev-workspace:api-foundation-build-\d+-\d+ /);
  const tags = events.filter((e) => e.startsWith('docker tag'));
  assert.equal(tags.length, 1);
  assert.match(tags[0], new RegExp(`offscreen-dev-workspace:api-foundation-${fp}$`));
  assert.equal(events.filter((e) => e.startsWith('loader')).length, 1);
  assert.equal(events.some((e) => /dev-2-(web|api|authority|worker)/.test(e)), false);
});

test('api conflicting label is never overwritten, built or distributed', () => {
  const setup = installApi('api-foreign-', { existingLabel: 'e'.repeat(64) });
  const result = runApi(setup);
  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /different fingerprint label/);
  const events = log(setup);
  assert.equal(events.some((e) => /^docker (build|tag|rmi)/.test(e)), false);
  assert.equal(events.some((e) => e.startsWith('loader') || e.startsWith('kind')), false);
  assert.equal(result.stdout, '');
});

test('api route accepts only exact arity and runs nothing otherwise', () => {
  for (const args of [
    ['--api-foundation-artifact'],
    ['--api-foundation-artifact', 'dev-0'],
    ['--api-foundation-artifact', 'web'],
    ['--api-foundation-artifact', 'dev-2', 'extra'],
    ['--api-foundation-artifact', 'dev-2', 'offscreen-dev-workspace:api-foundation-x'],
  ]) {
    const setup = installApi('api-args-');
    const result = runApi(setup, args);
    assert.notEqual(result.status, 0, args.join(' '));
    assert.deepEqual(log(setup), [], args.join(' '));
  }
});

test('api route leaves agent and union locks untouched', () => {
  const fp = apiFingerprint();
  const setup = installApi('api-locks-', { existingLabel: fp });
  assert.equal(runApi(setup).status, 0);
  const locks = readdirSync(join(setup.root, 'offscreen-dev-image-locks')).sort();
  assert.deepEqual(locks, ['.recompute.lock', `api-foundation-${fp}.lock`]);
});
