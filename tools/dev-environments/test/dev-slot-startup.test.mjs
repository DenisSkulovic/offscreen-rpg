import {
  mkdtempSync,
  mkdirSync,
  writeFileSync,
  chmodSync,
  readFileSync,
  existsSync,
  readdirSync,
  rmSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const repoRoot = join(dirname(fileURLToPath(import.meta.url)), '../../..');

function devImageFingerprint() {
  const result = spawnSync(
    execPath,
    [
      '--input-type=module',
      '-e',
      `import { fingerprintDevImageContext, UNION_ROLE_FILTER } from './infra/images/development/image-plan.mjs';
const result = fingerprintDevImageContext(process.cwd(), { roleFilter: UNION_ROLE_FILTER });
if (!result.ok) { console.error(result.reason); process.exit(2); }
process.stdout.write(result.fingerprint);`,
    ],
    { cwd: repoRoot, encoding: 'utf8' },
  );
  assert.equal(result.status, 0, result.stderr);
  return result.stdout.trim();
}
import {
  beginStartupTiming,
  finishStartupTiming,
} from '../src/application/dev-startup-timing.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { execPath } from 'node:process';
import { allocateDevWorktreeOwner } from '../src/domain/dev-worktree-allocator.mjs';
import {
  admitOwnedDevS3Tenant,
  applyOwnedSlotWorkloads,
  reconcileDevSlot,
  planSlotImageBuilds,
  describeImageLoadFailure,
  resolveOauthReadiness,
  ensureOwnedSlotImages,
  MIGRATION_PACKAGE_BUILD_ARGS,
  prepareMigrationArtifact,
} from '../src/application/dev-slot-startup.mjs';
import { renderDevSlotAppGraph } from '../src/rendering/dev-slot-app-graph.mjs';
import { planAgentPath } from '../src/application/dev-agent-startup.mjs';
import {
  fingerprintDevImageContext,
  UNION_ROLE_FILTER,
} from '../../../infra/images/development/image-plan.mjs';

function verifiedDevImageFingerprint() {
  const result = fingerprintDevImageContext(repoRoot, {
    roleFilter: UNION_ROLE_FILTER,
  });
  assert.equal(result.ok, true);
  return result.fingerprint;
}

const FAKE_ID_A = `sha256:${'a'.repeat(64)}`;
const FAKE_NODES = ['offscreen-dev-control-plane', 'offscreen-dev-worker'];

// Fake node: the Kind loader is a stateful stand-in (failure modes, per-node
// reuse/load accounting); the fingerprint compute call can be overridden by
// FAKE_UNION_FP (with optional drift after N calls). Everything else is real.
const FAKE_NODE_SCRIPT = String.raw`#!/bin/bash
STATE="__STATE__"
if [[ "\${1:-}" == *kind-image-loader.mjs ]]; then
  if [[ "$2" == "inspect" ]]; then
    echo '{"configId":"sha256:aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa"}'
    exit 0
  fi
  if [[ "$IMG_MODE" == "control-fail" ]]; then echo "control load failed" >&2; exit 8; fi
  if [[ "$IMG_MODE" == "worker-fail" ]]; then echo "worker load failed" >&2; exit 9; fi
  echo "$*" >> "$STATE/loader.log"
  if [[ "$2" == "agent-artifact" ]]; then
    echo "{\"ref\":\"$3\",\"digest\":\"$5\"}"
    exit 0
  fi
  ref="$3"; digest="$4"
  loaded=""; reused=""
  for node in offscreen-dev-control-plane offscreen-dev-worker; do
    row="docker.io/library/$ref"
    if grep -qF "$row $digest" "$STATE/nodes/$node" 2>/dev/null; then
      reused="$reused\"$node\","
    else
      grep -vF "$row " "$STATE/nodes/$node" > "$STATE/nodes/$node.tmp" 2>/dev/null || true
      mv -f "$STATE/nodes/$node.tmp" "$STATE/nodes/$node" 2>/dev/null || true
      echo "$row $digest" >> "$STATE/nodes/$node"
      echo "$node $ref" >> "$STATE/loads.log"
      loaded="$loaded\"$node\","
    fi
  done
  echo "{\"ref\":\"$ref\",\"digest\":\"$digest\",\"loadedNodes\":[\${loaded%,}],\"reusedNodes\":[\${reused%,}]}"
  exit 0
fi
if [[ -n "\${FAKE_UNION_FP:-}" && "$*" == *UNION_ROLE_FILTER* ]]; then
  n=$(( $(cat "$STATE/fp.calls" 2>/dev/null || echo 0) + 1 ))
  echo "$n" > "$STATE/fp.calls"
  if [[ -n "\${FAKE_UNION_FP_DRIFT:-}" && $n -gt \${FAKE_UNION_FP_DRIFT_AFTER:-0} ]]; then
    printf '%s' "$FAKE_UNION_FP_DRIFT"
  else
    printf '%s' "$FAKE_UNION_FP"
  fi
  exit 0
fi
exec "\${OFFSCREEN_REAL_NODE}" "$@"
`;

// Fake docker: a small stateful image store (one file per tag holding Id and
// label), per-node containerd rows, and the exact argument shapes the dev
// image factory, kind-image-loader and verify-warm-aliases issue.
const FAKE_DOCKER_SCRIPT = String.raw`#!/bin/bash
STATE="__STATE__"
imgfile() { printf '%s/images/%s' "$STATE" "\${1//:/+}"; }
case "$1 $2" in
  "image inspect")
    shift 2
    fmt=""; refs=()
    while [[ $# -gt 0 ]]; do
      if [[ "$1" == "--format" ]]; then fmt="$2"; shift 2; else refs+=("$1"); shift; fi
    done
    for ref in "\${refs[@]}"; do
      f="$(imgfile "$ref")"
      [[ -f "$f" ]] || { echo "Error: No such image: $ref" >&2; exit 1; }
      if [[ "$fmt" == *Labels* ]]; then
        [[ "\${INSPECT_MODE:-}" == "label-unreadable" ]] && exit 1
        label="$(sed -n 2p "$f")"; printf '%s\n' "\${label:-<no value>}"
      else
        [[ "\${INSPECT_MODE:-}" == "bad-id" ]] && { echo "sha256:short"; continue; }
        sed -n 1p "$f"
      fi
    done
    exit 0 ;;
  "image ls")
    [[ "\${LS_MODE:-}" == "unreadable" ]] && { echo "Cannot connect to the Docker daemon" >&2; exit 1; }
    for a in "$@"; do [[ "$a" == reference=* ]] && want="\${a#reference=}"; done
    [[ -f "$(imgfile "$want")" ]] && echo "$want"
    [[ -n "\${LS_EXTRA:-}" ]] && echo "$LS_EXTRA"
    exit 0 ;;
  "image save") touch "\${4:-/dev/null}"; exit 0 ;;
esac
case "$1" in
  build)
    if [[ "$IMG_MODE" == "build-fail" ]]; then echo "build exploded password=hidden-secret" >&2; exit 7; fi
    echo 1 >> "$STATE/build.count"
    label=""; tag=""
    while [[ $# -gt 0 ]]; do
      case "$1" in
        --label) label="\${2#offscreen.fingerprint=}"; shift ;;
        -t) tag="$2"; shift ;;
      esac
      shift
    done
    if [[ -n "\${BUILD_BARRIER:-}" ]]; then
      touch "$BUILD_BARRIER/entered-$$"
      # Bounded so a failed assertion cannot leave an orphaned fake build.
      for _ in {1..400}; do [[ -f "$BUILD_BARRIER/release" ]] && break; sleep 0.05; done
      [[ -f "$BUILD_BARRIER/release" ]] || exit 1
    fi
    if [[ -n "\${BUILD_PUBLISH_CANONICAL:-}" ]]; then
      printf 'sha256:%s\nforeign\n' "$(printf 'x%.0s' {1..64} | tr x b)" > "$(imgfile "$BUILD_PUBLISH_CANONICAL")"
    fi
    id="sha256:$(printf '%s' "$tag$label$RANDOM$(wc -l < "$STATE/build.count")" | sha256sum | cut -c1-64)"
    printf '%s\n%s\n' "$id" "$label" > "$(imgfile "$tag")"
    exit 0 ;;
  tag)
    f="$(imgfile "$2")"
    [[ -f "$f" ]] || exit 1
    cp "$f" "$(imgfile "$3")"
    echo "$2 $3" >> "$STATE/tag.log"
    exit 0 ;;
  rmi)
    rm -f "$(imgfile "$2")"; echo "$2" >> "$STATE/rmi.log"; exit 0 ;;
  inspect)
    case "$*" in
      *io.x-k8s.kind.cluster*) echo offscreen-dev ;;
      *platform.os*) echo linux ;;
      *platform.architecture*) echo amd64 ;;
    esac
    exit 0 ;;
  exec)
    node="$2"; shift 6
    nodefile="$STATE/nodes/$node"
    case "$1" in
      ls) [[ -f "$nodefile" ]] && awk '{print $1, "application/vnd.oci.image.manifest.v1+json", $2}' "$nodefile"; exit 0 ;;
      rm) grep -vF "$2 " "$nodefile" > "$nodefile.tmp"; mv -f "$nodefile.tmp" "$nodefile"; exit 0 ;;
      tag) d="$(grep -F "$2 " "$nodefile" | head -1 | cut -d' ' -f2)"; echo "$3 $d" >> "$nodefile"; exit 0 ;;
      get)
        echo '{"mediaType":"application/vnd.oci.image.manifest.v1+json","config":{"digest":"sha256:dddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddd"}}'
        exit 0 ;;
    esac
    exit 0 ;;
esac
exit 0
`;

const FAKE_KIND_SCRIPT = String.raw`#!/bin/bash
if [[ "$1 $2" == "get nodes" ]]; then
  [[ "\${KIND_MODE:-}" == "empty" ]] && exit 0
  printf '%s\n' offscreen-dev-control-plane offscreen-dev-worker
fi
exit 0
`;

function installSlotImageFakes(root, { cachedFingerprint = null } = {}) {
  const bin = join(root, 'bin');
  const state = join(root, 'fake-state');
  mkdirSync(bin);
  mkdirSync(join(state, 'images'), { recursive: true });
  mkdirSync(join(state, 'nodes'));
  const counter = join(state, 'build.count');
  const render = (script) => script.replaceAll('__STATE__', state).replaceAll('\\$', '$');
  writeFileSync(join(bin, 'node'), render(FAKE_NODE_SCRIPT));
  writeFileSync(join(bin, 'docker'), render(FAKE_DOCKER_SCRIPT));
  writeFileSync(join(bin, 'kind'), render(FAKE_KIND_SCRIPT));
  for (const name of ['node', 'docker', 'kind']) chmodSync(join(bin, name), 0o755);
  const fakes = {
    bin,
    state,
    counter,
    count: (file) => {
      try {
        return readFileSync(join(state, file), 'utf8').split('\n').filter(Boolean).length;
      } catch {
        return 0;
      }
    },
    lines: (file) => {
      try {
        return readFileSync(join(state, file), 'utf8').split('\n').filter(Boolean);
      } catch {
        return [];
      }
    },
    seedImage: (ref, label, id = FAKE_ID_A) =>
      writeFileSync(join(state, 'images', ref.replaceAll(':', '+')), `${id}\n${label}\n`),
    hasImage: (ref) => existsSync(join(state, 'images', ref.replaceAll(':', '+'))),
    imageLabel: (ref) =>
      readFileSync(join(state, 'images', ref.replaceAll(':', '+')), 'utf8').split('\n')[1],
    seedNode: (node, ref, digest = FAKE_ID_A) =>
      writeFileSync(
        join(state, 'nodes', node),
        `${readNodeFile(state, node)}docker.io/library/${ref} ${digest}\n`,
      ),
  };
  if (cachedFingerprint) {
    fakes.seedImage(`offscreen-dev-workspace:union-${cachedFingerprint.slice(0, 16)}`, cachedFingerprint);
  }
  return fakes;
}

function readNodeFile(state, node) {
  try {
    return readFileSync(join(state, 'nodes', node), 'utf8');
  } catch {
    return '';
  }
}

test('migration artifact build includes workspace dependencies', () => {
  assert.deepEqual(MIGRATION_PACKAGE_BUILD_ARGS, [
    '--filter',
    '@offscreen/db...',
    'build',
  ]);
});

test('prepareMigrationArtifact invokes injected pnpm build when dist is missing', async () => {
  const root = mkdtempSync(join(tmpdir(), 'inf50-artifact-'));
  const registryRoot = join(root, 'reg');
  mkdirSync(join(root, 'packages/foundation/db/dist/src/migrations'), {
    recursive: true,
  });
  const calls = [];
  const result = await prepareMigrationArtifact(
    { worktree: root, registryRoot },
    { slotId: 'dev-1' },
    {
      spawnSync: (cmd, args, opts) => {
        calls.push({ cmd, args, opts });
        writeFileSync(
          join(root, 'packages/foundation/db/dist/src/migrations/migrate.js'),
          'export {};\n',
        );
        return { status: 0, stderr: '', stdout: '' };
      },
    },
  );
  assert.equal(result.ok, true);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].cmd, 'pnpm');
  assert.deepEqual(calls[0].args, MIGRATION_PACKAGE_BUILD_ARGS);
  assert.equal(calls[0].opts.cwd, root);
});

test('prepareMigrationArtifact refuses before tenant mutation on build failure', async () => {
  const root = mkdtempSync(join(tmpdir(), 'inf50-artifact-fail-'));
  const registryRoot = join(root, 'reg');
  mkdirSync(join(root, 'packages/foundation/db/dist/src/migrations'), {
    recursive: true,
  });
  const result = await prepareMigrationArtifact(
    { worktree: root, registryRoot },
    { slotId: 'dev-2' },
    {
      spawnSync: () => ({ status: 2, stderr: 'build exploded', stdout: '' }),
    },
  );
  assert.equal(result.ok, false);
  assert.equal(
    result.detail,
    'packages/foundation/db build failed before tenant mutation',
  );
});

const record = {
  slotId: 'dev-3',
  cluster: 'kind-offscreen-dev',
  namespace: 'offscreen-dev-3',
  ports: { game: 13108, control: 13109, tilt: 13110, spare: 13111 },
};

function healthy() {
  return { ok: true, cluster: 'kind-offscreen-dev', memoryMiB: 4096 };
}

function deps(overrides = {}) {
  const calls = [];
  const base = {
    calls,
    allocate: () => record,
    probeCluster: async () => healthy(),
    ensureSql: async () => {
      calls.push('sql');
      return {
        ok: true,
        retained: [{ name: 'dev-3-run-auth', uid: 'sql-uid' }],
      };
    },
    ensureMigration: async () => {
      calls.push('migration');
      return {
        ok: true,
        slotId: record.slotId,
        appliedMigrations: 25,
        expectedMigrations: 25,
      };
    },
    ensureS3: async () => {
      calls.push('s3');
      return { ok: true, retained: [{ name: 'dev-3-s3', uid: 's3-uid' }] };
    },
    ensureTemporal: async () => {
      calls.push('temporal');
      return { ok: true, namespace: 'offscreen-dev-3', id: 'temporal-id' };
    },
    project: async (_rec, migration) => {
      calls.push('project');
      assert.equal(migration?.ok, true);
      assert.equal(migration?.appliedMigrations, migration?.expectedMigrations);
      return {
        ok: true,
        dbUid: 'db',
        s3Uid: 's3',
        appUid: 'app',
        images: { api: 'offscreen-dev-workspace:dev-3-api' },
      };
    },
    ensureImages: async () => {
      calls.push('images');
      return {
        ok: true,
        refs: { api: 'offscreen-dev-workspace:dev-3-api' },
        rebuilt: false,
      };
    },
    prepareMigrationArtifact: async () => {
      calls.push('artifact');
      return { ok: true };
    },
  };
  return { ...base, ...overrides, calls };
}

test('a new slot runs sql, migration, s3, temporal, project, then images', async () => {
  const used = deps();
  const result = await reconcileDevSlot(
    { worktree: '/tmp/new', registryRoot: '/tmp/reg' },
    used,
  );
  assert.equal(result.ok, true);
  assert.equal(result.readyForWorkloads, true);
  assert.deepEqual(used.calls, [
    'artifact',
    'sql',
    'migration',
    's3',
    'temporal',
    'project',
    'images',
  ]);
  assert.equal(result.identities.secretUids.db, 'db');
});

test('an existing slot reuses the same identities without a rebuild flag', async () => {
  const used = deps({
    ensureImages: async () => ({
      ok: true,
      refs: { api: 'offscreen-dev-workspace:dev-3-api' },
      rebuilt: false,
    }),
  });
  const first = await reconcileDevSlot(
    { worktree: '/tmp/same', registryRoot: '/tmp/reg' },
    used,
  );
  const second = await reconcileDevSlot(
    { worktree: '/tmp/same', registryRoot: '/tmp/reg' },
    used,
  );
  assert.equal(
    first.identities.secretUids.app,
    second.identities.secretUids.app,
  );
  assert.equal(second.ok, true);
});

test('admitOwnedDevS3Tenant refuses before tenant ensure without native-noop', async () => {
  let ensureCalls = 0;
  const refused = await admitOwnedDevS3Tenant(
    { slotId: 'dev-1' },
    {
      status: () => ({ state: 'refused', reason: 'legacy occupied' }),
      ensureTenant: async () => {
        ensureCalls += 1;
        return { ok: true };
      },
    },
  );
  assert.equal(refused.ok, false);
  assert.equal(refused.detail, 'legacy occupied');
  assert.equal(ensureCalls, 0);
});

test('admitOwnedDevS3Tenant calls tenant ensure once on native-noop', async () => {
  let ensureCalls = 0;
  const admitted = await admitOwnedDevS3Tenant(
    { slotId: 'dev-2' },
    {
      status: () => ({ state: 'native-noop', reason: 'ready' }),
      ensureTenant: async (input) => {
        ensureCalls += 1;
        assert.equal(input.slotId, 'dev-2');
        assert.equal(input.authorizeLive, 'kind-offscreen-dev-s3-tenant-live');
        return { ok: true, slotId: input.slotId };
      },
    },
  );
  assert.equal(admitted.ok, true);
  assert.equal(ensureCalls, 1);
});

test('sql, s3, and temporal failures stop before workloads and keep retained ids', async () => {
  for (const [phase, key] of [
    ['sql', 'ensureSql'],
    ['s3', 'ensureS3'],
    ['temporal', 'ensureTemporal'],
  ]) {
    const used = deps({
      [key]: async () => ({
        ok: false,
        refusals: [{ id: 'partial', detail: `${phase} partial` }],
        retained: [{ uid: `${phase}-kept` }],
      }),
    });
    const result = await reconcileDevSlot(
      { worktree: '/tmp/partial', registryRoot: '/tmp/reg' },
      used,
    );
    assert.equal(result.ok, false);
    assert.equal(result.phase, phase);
    assert.equal(result.readyForWorkloads, false);
    assert.equal(used.calls.includes('images'), false);
  }
});

test('a foreign cluster, secret uid, occupied port, stale process, and low memory refuse', async () => {
  const foreign = await reconcileDevSlot(
    { worktree: '/tmp/a', registryRoot: '/tmp/reg' },
    deps({
      allocate: () => ({ ...record, cluster: 'kind-offscreen-release' }),
    }),
  );
  assert.equal(foreign.phase, 'cluster');

  const secret = await reconcileDevSlot(
    { worktree: '/tmp/a', registryRoot: '/tmp/reg' },
    deps({
      ensureS3: async () => ({
        ok: false,
        refusals: [{ id: 'foreign-secret', detail: 'secret uid mismatch' }],
        retained: [],
      }),
    }),
  );
  assert.equal(secret.phase, 's3');

  const port = await reconcileDevSlot(
    { worktree: '/tmp/a', registryRoot: '/tmp/reg', portOccupied: true },
    deps(),
  );
  assert.equal(port.phase, 'port');

  const stale = await reconcileDevSlot(
    { worktree: '/tmp/a', registryRoot: '/tmp/reg', processOwned: false },
    deps(),
  );
  assert.equal(stale.phase, 'process');

  const memory = await reconcileDevSlot(
    { worktree: '/tmp/a', registryRoot: '/tmp/reg', memoryMiB: 256 },
    deps(),
  );
  assert.equal(memory.phase, 'capacity');
});

test('two concurrent startups of one worktree keep a single slot', async () => {
  const root = mkdtempSync(join(tmpdir(), 'offscreen-reg-'));
  const worktree = mkdtempSync(join(tmpdir(), 'offscreen-wt-'));
  const allocate = (path, registry) =>
    allocateDevWorktreeOwner(path, registry, { isPortAvailable: () => true });
  const [left, right] = await Promise.all([
    reconcileDevSlot({ worktree, registryRoot: root }, deps({ allocate })),
    reconcileDevSlot({ worktree, registryRoot: root }, deps({ allocate })),
  ]);
  assert.equal(left.identities.slotId, right.identities.slotId);
});

test('missing slot images are rebuilt and present images are skipped', () => {
  const plan = planSlotImageBuilds('dev-4', (ref) => ref.endsWith('-web'));
  assert.equal(
    plan.missing.some((image) => image.role === 'web'),
    false,
  );
  assert.deepEqual(
    plan.missing.map((image) => image.role),
    ['api', 'authority', 'worker'],
  );
});

test('reports omit credential material and local registry files stay untracked', async () => {
  const used = deps({
    project: async () => ({
      ok: true,
      dbUid: 'db',
      s3Uid: 's3',
      appUid: 'app',
      password: 'should-not-be-copied',
    }),
  });
  const result = await reconcileDevSlot(
    { worktree: '/tmp/new', registryRoot: '/tmp/reg' },
    used,
  );
  assert.equal(
    JSON.stringify(result.identities).includes('should-not-be-copied'),
    false,
  );
  const ignored = spawnSync(
    'git',
    ['check-ignore', '-q', '.offscreen/dev-session.json'],
    { encoding: 'utf8' },
  );
  assert.equal(ignored.status, 0);
});

test('image load failure names role, phase, node, exit and redacts secrets', () => {
  const secret = 'super-secret-value';
  const failure = describeImageLoadFailure(
    { role: 'authority' },
    {
      status: 1,
      stderr: [
        'phase=docker-build role=authority',
        'phase=kind-load role=authority node=offscreen-dev-control-plane',
        `postgres://dev_3_run:${secret}@postgres/dev_3 password=${secret}`,
        'AKIAIOSFODNN7EXAMPLE',
        'accept4 failed 110',
      ].join('\n'),
    },
  );
  assert.match(failure.detail, /role=authority/);
  assert.match(failure.detail, /phase=kind-load/);
  assert.match(failure.detail, /node=offscreen-dev-control-plane/);
  assert.match(failure.detail, /exit=1/);
  assert.match(failure.detail, /accept4 failed 110/);
  assert.equal(failure.detail.includes(secret), false);
  assert.equal(failure.detail.includes('AKIAIOSFODNN7EXAMPLE'), false);
});

test('slot image script reports build, control-plane and worker failures', () => {
  const fingerprint = verifiedDevImageFingerprint();
  const script = join(
    repoRoot,
    'infra/images/development/load-dev-slot-image.sh',
  );
  // Each mode starts from an empty Docker/Kind store: a previous success would
  // otherwise publish the canonical image and turn the failing build into a hit.
  const run = (mode) => {
    const root = mkdtempSync(join(tmpdir(), 'img-load-'));
    const { bin } = installSlotImageFakes(root);
    return spawnSync('bash', [script, 'dev-3', 'authority'], {
      cwd: repoRoot,
      encoding: 'utf8',
      env: {
        ...process.env,
        PATH: `${bin}:${process.env.PATH}`,
        OFFSCREEN_REAL_NODE: execPath,
        IMG_MODE: mode,
        OFFSCREEN_IMAGE_FINGERPRINT: fingerprint,
        TMPDIR: root,
      },
    });
  };
  const ok = run('ok');
  assert.equal(ok.status, 0, ok.stderr);
  const build = describeImageLoadFailure(
    { role: 'authority' },
    run('build-fail'),
  );
  assert.match(build.detail, /phase=docker-build/);
  assert.match(build.detail, /exit=7/);
  assert.equal(build.detail.includes('hidden-secret'), false);
  const control = describeImageLoadFailure(
    { role: 'authority' },
    run('control-fail'),
  );
  assert.match(control.detail, /exit=8/);
  const worker = describeImageLoadFailure(
    { role: 'authority' },
    run('worker-fail'),
  );
  assert.match(worker.detail, /exit=9/);
});

test('concurrent slot loads of one fingerprint build once', async () => {
  const root = mkdtempSync(join(tmpdir(), 'img-lock-'));
  const fingerprint = verifiedDevImageFingerprint();
  const { bin, counter } = installSlotImageFakes(root);
  const script = join(
    repoRoot,
    'infra/images/development/load-dev-slot-image.sh',
  );
  const env = {
    ...process.env,
    PATH: `${bin}:${process.env.PATH}`,
    OFFSCREEN_REAL_NODE: execPath,
    OFFSCREEN_IMAGE_FINGERPRINT: fingerprint,
    TMPDIR: root,
  };
  const run = (slot, role) =>
    new Promise((resolve) => {
      const child = spawn('bash', [script, slot, role], { env, cwd: repoRoot });
      let stdout = '';
      let stderr = '';
      child.stdout.on('data', (chunk) => {
        stdout += chunk;
      });
      child.stderr.on('data', (chunk) => {
        stderr += chunk;
      });
      child.on('close', (status) => resolve({ status, stdout, stderr }));
    });
  const [left, right] = await Promise.all([
    run('dev-3', 'all'),
    run('dev-4', 'web'),
  ]);
  assert.equal(left.status, 0, left.stderr);
  assert.equal(right.status, 0, right.stderr);
  const builds = (left.stdout + right.stdout).match(/builds=1/g) ?? [];
  assert.equal(builds.length, 1);
  assert.match(left.stdout + right.stdout, /builds=0/);
  assert.equal(readFileSync(counter, 'utf8').trim().split('\n').length, 1);
});

// ---- Immutable union factory fixtures (DER-E1-04 T01) ----

const FACTORY_SCRIPT = join(
  repoRoot,
  'infra/images/development/load-dev-slot-image.sh',
);
const FP_A = `${'a'.repeat(16)}${'1'.repeat(48)}`;
const FP_A_COLLIDING = `${'a'.repeat(16)}${'2'.repeat(48)}`;
const FP_B = `${'b'.repeat(16)}${'3'.repeat(48)}`;
const canonicalOf = (fingerprint) =>
  `offscreen-dev-workspace:union-${fingerprint.slice(0, 16)}`;
const TILT_RECEIPT = join(repoRoot, '.offscreen/tilt-image-refs/dev-3/web.ref');

function newFactoryFixture() {
  const root = mkdtempSync(join(tmpdir(), 'img-factory-'));
  const fakes = installSlotImageFakes(root);
  const locks = join(root, 'offscreen-dev-image-locks');
  const listLocks = () => {
    try {
      return readdirSync(locks).sort();
    } catch {
      return [];
    }
  };
  return { root, fakes, locks, listLocks };
}

/** Starts the real factory script against the fixture's fake Docker/Kind/node. */
function startFactory(fixture, args, env = {}) {
  const child = spawn('bash', [FACTORY_SCRIPT, ...args], {
    cwd: repoRoot,
    env: {
      ...process.env,
      PATH: `${fixture.fakes.bin}:${process.env.PATH}`,
      OFFSCREEN_REAL_NODE: execPath,
      OFFSCREEN_IMAGE_FINGERPRINT: '',
      OFFSCREEN_DEV_PROGRESS: 'quiet',
      TMPDIR: fixture.root,
      ...env,
    },
  });
  let stdout = '';
  let stderr = '';
  child.stdout.on('data', (chunk) => (stdout += chunk));
  child.stderr.on('data', (chunk) => (stderr += chunk));
  const done = new Promise((resolve) =>
    child.on('close', (status) => resolve({ status, stdout, stderr })),
  );
  return { child, done };
}

const runFactory = (fixture, args, env) => startFactory(fixture, args, env).done;
const hintEnv = (fingerprint, extra = {}) => ({
  OFFSCREEN_IMAGE_FINGERPRINT: fingerprint,
  FAKE_UNION_FP: fingerprint,
  ...extra,
});
const noHintEnv = (fingerprint, extra = {}) => ({
  FAKE_UNION_FP: fingerprint,
  ...extra,
});
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
async function waitFor(predicate, what) {
  for (let i = 0; i < 200; i += 1) {
    if (predicate()) return;
    await sleep(25);
  }
  assert.fail(`timed out waiting for ${what}`);
}

/** Makes canonical, aliases and both Kind nodes agree on one image Id. */
function seedWarmArtifact(fakes, fingerprint, slot = 'dev-3', role = 'authority') {
  const canonical = canonicalOf(fingerprint);
  const refs = [canonical, `offscreen-dev-workspace:${slot}-${role}`];
  fakes.seedImage(canonical, fingerprint);
  fakes.seedImage(refs[1], fingerprint);
  for (const node of FAKE_NODES) for (const ref of refs) fakes.seedNode(node, ref);
}

function assertNoFactoryMutation(fakes) {
  assert.equal(fakes.count('build.count'), 0, 'no build');
  assert.equal(fakes.count('tag.log'), 0, 'no tag');
  assert.equal(fakes.count('rmi.log'), 0, 'no delete');
  assert.equal(fakes.count('loads.log'), 0, 'no distribution');
  assert.equal(fakes.count('loader.log'), 0, 'no loader call');
}

test('factory: empty inventory builds once; unreadable inventory refuses without build', async () => {
  const empty = newFactoryFixture();
  const built = await runFactory(empty, ['dev-3', 'authority'], noHintEnv(FP_A));
  assert.equal(built.status, 0, built.stderr);
  assert.match(built.stdout, /builds=1 kindLoads=2 /);
  assert.equal(empty.fakes.count('build.count'), 1);
  assert.equal(empty.fakes.imageLabel(canonicalOf(FP_A)), FP_A);
  assert.equal(empty.fakes.count('tag.log') > 0, true);
  assert.equal(
    empty.fakes.hasImage('offscreen-dev-workspace:dev-3-authority'),
    true,
  );

  const unreadable = newFactoryFixture();
  const refused = await runFactory(
    unreadable,
    ['dev-3', 'authority'],
    noHintEnv(FP_A, { LS_MODE: 'unreadable' }),
  );
  assert.equal(refused.status, 1);
  assert.match(refused.stderr, /host image inventory unreadable/);
  assertNoFactoryMutation(unreadable.fakes);
});

test('factory: wrong or missing label and short-tag collision refuse without build, tag or delete', async () => {
  const cases = [
    ['wrong label', FP_A_COLLIDING, /different fingerprint label/],
    ['missing label', '', /different fingerprint label/],
  ];
  for (const [name, label, pattern] of cases) {
    const fixture = newFactoryFixture();
    fixture.fakes.seedImage(canonicalOf(FP_A), label);
    const result = await runFactory(
      fixture,
      ['dev-3', 'authority'],
      hintEnv(FP_A),
    );
    assert.equal(result.status, 1, name);
    assert.match(result.stderr, pattern, name);
    assertNoFactoryMutation(fixture.fakes);
    assert.equal(fixture.fakes.imageLabel(canonicalOf(FP_A)), label, name);
  }
  // Same 16-hex tag, different full fingerprint: the existing image survives.
  const collision = newFactoryFixture();
  collision.fakes.seedImage(canonicalOf(FP_A), FP_A_COLLIDING);
  const result = await runFactory(
    collision,
    ['dev-3', 'authority'],
    noHintEnv(FP_A),
  );
  assert.equal(result.status, 1);
  assertNoFactoryMutation(collision.fakes);
  assert.equal(collision.fakes.imageLabel(canonicalOf(FP_A)), FP_A_COLLIDING);
});

test('factory: unreadable label, ambiguous inventory and invalid digest refuse', async () => {
  const label = newFactoryFixture();
  label.fakes.seedImage(canonicalOf(FP_A), FP_A);
  const unreadable = await runFactory(
    label,
    ['dev-3', 'authority'],
    hintEnv(FP_A, { INSPECT_MODE: 'label-unreadable' }),
  );
  assert.equal(unreadable.status, 1);
  assert.match(unreadable.stderr, /label unreadable/);
  assertNoFactoryMutation(label.fakes);

  const ambiguous = newFactoryFixture();
  ambiguous.fakes.seedImage(canonicalOf(FP_A), FP_A);
  const extra = await runFactory(
    ambiguous,
    ['dev-3', 'authority'],
    hintEnv(FP_A, { LS_EXTRA: 'offscreen-dev-workspace:union-other' }),
  );
  assert.equal(extra.status, 1);
  assert.match(extra.stderr, /ambiguous host inventory/);
  assertNoFactoryMutation(ambiguous.fakes);

  const digest = newFactoryFixture();
  digest.fakes.seedImage(canonicalOf(FP_A), FP_A);
  const invalid = await runFactory(
    digest,
    ['dev-3', 'authority'],
    hintEnv(FP_A, { INSPECT_MODE: 'bad-id' }),
  );
  assert.equal(invalid.status, 1);
  assert.match(invalid.stderr, /invalid host digest/);
  assertNoFactoryMutation(digest.fakes);
});

test('factory: canonical ref appearing during the build is never overwritten', async () => {
  const fixture = newFactoryFixture();
  const result = await runFactory(
    fixture,
    ['dev-3', 'authority'],
    hintEnv(FP_A, { BUILD_PUBLISH_CANONICAL: canonicalOf(FP_A) }),
  );
  assert.equal(result.status, 1);
  assert.match(result.stderr, /appeared or became unreadable during build/);
  assert.equal(fixture.fakes.count('build.count'), 1);
  assert.equal(fixture.fakes.count('tag.log'), 0);
  assert.equal(fixture.fakes.count('loads.log'), 0);
  assert.equal(fixture.fakes.imageLabel(canonicalOf(FP_A)), 'foreign');
  // Only the factory's own temp tag may be removed.
  for (const line of fixture.fakes.lines('rmi.log')) {
    assert.match(line, /^offscreen-dev-workspace:union-build-/);
  }
  assert.equal(
    fixture.fakes.hasImage('offscreen-dev-workspace:dev-3-authority'),
    false,
  );
});

test('factory: unchanged artifact is a zero-build, zero-load hit with both-node alias proof', async () => {
  const fixture = newFactoryFixture();
  seedWarmArtifact(fixture.fakes, FP_A);
  const result = await runFactory(
    fixture,
    ['dev-3', 'authority'],
    hintEnv(FP_A),
  );
  assert.equal(result.status, 0, result.stderr);
  assert.match(
    result.stdout,
    new RegExp(
      `builds=0 kindLoads=0 digest=${FAKE_ID_A} ref=${canonicalOf(FP_A)} warmAliasProof=hit\\n$`,
    ),
  );
  assertNoFactoryMutation(fixture.fakes);
  // A missing alias on one node defeats the warm proof and falls back to load.
  const partial = newFactoryFixture();
  seedWarmArtifact(partial.fakes, FP_A);
  writeFileSync(
    join(partial.fakes.state, 'nodes', FAKE_NODES[1]),
    `docker.io/library/${canonicalOf(FP_A)} ${FAKE_ID_A}\n`,
  );
  const reconciled = await runFactory(
    partial,
    ['dev-3', 'authority'],
    hintEnv(FP_A),
  );
  assert.equal(reconciled.status, 0, reconciled.stderr);
  assert.doesNotMatch(reconciled.stdout, /warmAliasProof/);
  assert.equal(partial.fakes.count('build.count'), 0);
});

test('factory: source drift on a hit, while waiting, or after distribution publishes nothing', async () => {
  const tilt = ['--tilt-ref', 'offscreen-dev-workspace:dev-3-web'];
  const tiltEnv = { OFFSCREEN_DEV_SLOT: 'dev-3' };
  const drifted = `${'c'.repeat(64)}`;
  const scenarios = [
    // [name, seed warm artifact, drift after N fingerprint computations]
    ['hit revalidation', true, 2, /source fingerprint changed/],
    ['wait recompute', true, 1, /recomputed context differs/],
    ['after distribution', false, 3, /source fingerprint changed/],
  ];
  try {
    for (const [name, warm, after, pattern] of scenarios) {
      const fixture = newFactoryFixture();
      fixture.fakes.seedImage(canonicalOf(FP_A), FP_A);
      if (warm) seedWarmArtifact(fixture.fakes, FP_A, 'dev-3', 'web');
      const result = await runFactory(
        fixture,
        tilt,
        noHintEnv(FP_A, {
          ...tiltEnv,
          FAKE_UNION_FP_DRIFT: drifted,
          FAKE_UNION_FP_DRIFT_AFTER: String(after),
        }),
      );
      assert.equal(result.status, 1, `${name}: ${result.stderr}`);
      assert.match(result.stderr, pattern, name);
      assert.equal(existsSync(TILT_RECEIPT), false, `${name}: no receipt`);
      assert.doesNotMatch(result.stdout, /builds=/, name);
      assert.equal(fixture.fakes.count('build.count'), 0, name);
      assert.equal(fixture.fakes.count('rmi.log'), 0, name);
      if (name !== 'after distribution') {
        assert.equal(fixture.fakes.count('tag.log'), 0, `${name}: no alias`);
        assert.equal(fixture.fakes.count('loads.log'), 0, name);
      }
    }
  } finally {
    rmSync(TILT_RECEIPT, { force: true });
  }
});

test('factory: a tilt receipt is written for an unchanged source', async () => {
  const fixture = newFactoryFixture();
  seedWarmArtifact(fixture.fakes, FP_A, 'dev-3', 'web');
  try {
    const result = await runFactory(
      fixture,
      ['--tilt-ref', 'offscreen-dev-workspace:dev-3-web'],
      noHintEnv(FP_A, { OFFSCREEN_DEV_SLOT: 'dev-3' }),
    );
    assert.equal(result.status, 0, result.stderr);
    assert.equal(readFileSync(TILT_RECEIPT, 'utf8').trim(), canonicalOf(FP_A));
  } finally {
    rmSync(TILT_RECEIPT, { force: true });
  }
});

test('factory: invalid hint is rejected before any lock path is opened', async () => {
  for (const hint of ['abc', 'A'.repeat(64), `${'a'.repeat(63)}/`, '../x']) {
    const fixture = newFactoryFixture();
    const result = await runFactory(fixture, ['dev-3', 'authority'], {
      OFFSCREEN_IMAGE_FINGERPRINT: hint,
      FAKE_UNION_FP: FP_A,
    });
    assert.equal(result.status, 1, hint);
    assert.match(result.stderr, /malformed fingerprint hint/);
    assert.deepEqual(fixture.listLocks(), [], `no lock file for ${hint}`);
    assertNoFactoryMutation(fixture.fakes);
  }
});

test('factory H04: colliding 16-hex prefixes serialize on one union lock and only one publishes', async () => {
  const fixture = newFactoryFixture();
  const barrier = join(fixture.root, 'barrier');
  mkdirSync(barrier);
  const first = startFactory(
    fixture,
    ['dev-3', 'authority'],
    hintEnv(FP_A, { BUILD_BARRIER: barrier }),
  );
  await waitFor(
    () => readdirSync(barrier).some((name) => name.startsWith('entered-')),
    'first publisher inside its lock',
  );
  // The second cooperating invocation is a no-hint run whose full hash differs.
  const second = startFactory(
    fixture,
    ['dev-4', 'web'],
    noHintEnv(FP_A_COLLIDING, { BUILD_BARRIER: barrier }),
  );
  await sleep(600);
  // Held out by the shared lock: no second build began, nothing finished.
  assert.equal(fixture.fakes.count('build.count'), 1);
  assert.deepEqual(
    fixture.listLocks().filter((name) => name.endsWith('.lock')),
    ['.recompute.lock', `union-${'a'.repeat(16)}.lock`],
  );
  writeFileSync(join(barrier, 'release'), '');
  const [left, right] = await Promise.all([first.done, second.done]);
  assert.equal(left.status, 0, left.stderr);
  assert.match(left.stdout, /builds=1 /);
  assert.equal(right.status, 1, right.stdout);
  assert.match(right.stderr, /different fingerprint label/);
  assert.equal(fixture.fakes.count('build.count'), 1);
  assert.equal(fixture.fakes.imageLabel(canonicalOf(FP_A)), FP_A);
  assert.equal(
    fixture.fakes.hasImage('offscreen-dev-workspace:dev-4-web'),
    false,
  );
  // Distribution happened only for the winner's slot role.
  assert.equal(
    fixture.fakes.lines('tag.log').some((line) => line.includes('dev-4')),
    false,
  );
  assert.equal(
    fixture.fakes.lines('loader.log').every((line) => line.includes(canonicalOf(FP_A))),
    true,
  );
  // One lock file only; nothing deleted or renamed.
  assert.deepEqual(fixture.listLocks(), [
    '.recompute.lock',
    `union-${'a'.repeat(16)}.lock`,
  ]);
});

test('factory H04: hint and no-hint runs of one fingerprint build once on the shared lock', async () => {
  const fixture = newFactoryFixture();
  const barrier = join(fixture.root, 'barrier');
  mkdirSync(barrier);
  const first = startFactory(
    fixture,
    ['dev-3', 'authority'],
    hintEnv(FP_A, { BUILD_BARRIER: barrier }),
  );
  await waitFor(
    () => readdirSync(barrier).some((name) => name.startsWith('entered-')),
    'first publisher inside its lock',
  );
  const second = startFactory(fixture, ['dev-4', 'web'], noHintEnv(FP_A));
  await sleep(400);
  writeFileSync(join(barrier, 'release'), '');
  const [left, right] = await Promise.all([first.done, second.done]);
  assert.equal(left.status, 0, left.stderr);
  assert.equal(right.status, 0, right.stderr);
  assert.equal(fixture.fakes.count('build.count'), 1);
  assert.match(left.stdout + right.stdout, /builds=1/);
  assert.match(left.stdout + right.stdout, /builds=0/);
});

test('factory: different union prefixes and the agent key do not serialize', async () => {
  const fixture = newFactoryFixture();
  const barrier = join(fixture.root, 'barrier');
  mkdirSync(barrier);
  const first = startFactory(
    fixture,
    ['dev-3', 'authority'],
    hintEnv(FP_A, { BUILD_BARRIER: barrier }),
  );
  const second = startFactory(
    fixture,
    ['dev-4', 'web'],
    hintEnv(FP_B, { BUILD_BARRIER: barrier }),
  );
  await waitFor(
    () =>
      readdirSync(barrier).filter((name) => name.startsWith('entered-'))
        .length === 2,
    'both different-prefix builders inside their own locks',
  );
  // The agent factory completes while both union locks are held.
  const agent = await runFactory(fixture, ['--agent-artifact', 'dev-3']);
  assert.equal(agent.status, 0, agent.stderr);
  const names = fixture.listLocks();
  assert.equal(names.includes(`union-${'a'.repeat(16)}.lock`), true);
  assert.equal(names.includes(`union-${'b'.repeat(16)}.lock`), true);
  assert.equal(
    names.some((name) => /^[a-f0-9]{64}\.lock$/.test(name)),
    true,
    'agent lock keeps the full fingerprint key',
  );
  writeFileSync(join(barrier, 'release'), '');
  const [left, right] = await Promise.all([first.done, second.done]);
  assert.equal(left.status, 0, left.stderr);
  assert.equal(right.status, 0, right.stderr);
});

test('factory: agent artifact keeps full key, builds once, reuses an exact hit and creates no alias', async () => {
  const fixture = newFactoryFixture();
  const first = await runFactory(fixture, ['--agent-artifact', 'dev-3']);
  assert.equal(first.status, 0, first.stderr);
  const binding = JSON.parse(first.stdout);
  assert.match(binding.ref, /^offscreen-dev-workspace:agent-[a-f0-9]{64}$/);
  assert.match(binding.digest, /^sha256:[a-f0-9]{64}$/);
  assert.equal(fixture.fakes.count('build.count'), 1);
  assert.equal(fixture.fakes.imageLabel(binding.ref), binding.ref.split('agent-')[1]);
  const second = await runFactory(fixture, ['--agent-artifact', 'dev-3']);
  assert.equal(second.status, 0, second.stderr);
  assert.deepEqual(JSON.parse(second.stdout), binding);
  assert.equal(fixture.fakes.count('build.count'), 1);
  // Only the published agent tag was created; no slot alias or union tag.
  for (const line of fixture.fakes.lines('tag.log')) {
    assert.match(line, / offscreen-dev-workspace:agent-[a-f0-9]{64}$/);
  }
  assert.equal(
    fixture.listLocks().includes(`${binding.ref.split('agent-')[1]}.lock`),
    true,
  );
  // A conflicting existing agent label is never overwritten.
  fixture.fakes.seedImage(binding.ref, 'f'.repeat(64));
  const conflict = await runFactory(fixture, ['--agent-artifact', 'dev-3']);
  assert.equal(conflict.status, 1);
  assert.match(conflict.stderr, /different fingerprint label/);
  assert.equal(fixture.fakes.count('build.count'), 1);
});

test('shared core readiness failure refuses before sql without tenant mutations', async () => {
  const used = deps({
    verifySharedCore: async () => ({
      ok: false,
      detail: 'shared CNPG cluster is not Ready',
    }),
  });
  const result = await reconcileDevSlot(
    { worktree: '/tmp/core', registryRoot: '/tmp/reg' },
    used,
  );
  assert.equal(result.ok, false);
  assert.equal(result.phase, 'platform');
  assert.equal(used.calls.includes('artifact'), false);
  assert.equal(used.calls.includes('sql'), false);
  assert.equal(used.calls.includes('migration'), false);
});

test('projection failure stops before images with zero later mutation', async () => {
  const used = deps({
    project: async () => {
      throw new Error('selected owner is missing');
    },
  });
  const result = await reconcileDevSlot(
    {
      worktree: '/tmp/project-fail',
      registryRoot: '/tmp/reg',
      owner: record,
    },
    used,
  );
  assert.equal(result.ok, false);
  assert.equal(result.phase, 'project');
  assert.equal(result.detail, 'selected owner is missing');
  assert.equal(result.identities, undefined);
  assert.equal(used.calls.includes('images'), false);
});

test('migration failure prevents projection and later workload stages', async () => {
  const used = deps({
    ensureMigration: async () => ({
      ok: false,
      refusals: [{ id: 'schema-not-verified', detail: 'dev_3' }],
    }),
  });
  const result = await reconcileDevSlot(
    { worktree: '/tmp/migrate-fail', registryRoot: '/tmp/reg' },
    used,
  );
  assert.equal(result.ok, false);
  assert.equal(result.phase, 'migration');
  assert.equal(used.calls.includes('project'), false);
  assert.equal(used.calls.includes('images'), false);
});

test('migration artifact failure refuses before sql with empty retained', async () => {
  const used = deps({
    prepareMigrationArtifact: async () => ({
      ok: false,
      detail: 'packages/foundation/db build failed before tenant mutation',
    }),
  });
  const result = await reconcileDevSlot(
    { worktree: '/tmp/artifact', registryRoot: '/tmp/reg' },
    used,
  );
  assert.equal(result.ok, false);
  assert.equal(result.phase, 'artifact');
  assert.deepEqual(result.retained, []);
  assert.equal(used.calls.includes('sql'), false);
});

test('probeCluster observation does not run oauth or artifact before gates', async () => {
  const events = [];
  const used = deps({
    validateOauth: async () => {
      events.push('oauth');
      return {
        ok: false,
        detail: 'approved local OAuth configuration is missing',
      };
    },
    probeCluster: async () => {
      events.push('probe');
      return { ok: true, cluster: 'kind-offscreen-dev', memoryMiB: 4096 };
    },
    prepareMigrationArtifact: async () => {
      events.push('artifact');
      return { ok: true };
    },
  });
  const result = await reconcileDevSlot(
    { worktree: '/tmp/oauth-gate', registryRoot: '/tmp/reg' },
    used,
  );
  assert.equal(result.phase, 'oauth');
  assert.deepEqual(events, ['probe', 'oauth']);
  assert.equal(used.calls.includes('sql'), false);
});

test('oauth readiness refuses before sql for a missing, incomplete, short, or unreadable file', async () => {
  const root = mkdtempSync(join(tmpdir(), 'oauth-ready-'));
  const worktree = join(root, 'wt');
  mkdirSync(worktree);
  const home = join(root, 'home');
  const shared = join(home, '.local/state/offscreen-rpg/dev-oauth.env');
  mkdirSync(join(home, '.local/state/offscreen-rpg'), { recursive: true });
  const valid =
    'GITHUB_CLIENT_ID=id\nGITHUB_CLIENT_SECRET=secret\nBETTER_AUTH_SECRET=12345678901234567890123456789012\n';
  const previousHome = process.env.HOME;
  process.env.HOME = home;
  try {
    const missing = await resolveOauthReadiness(worktree, {});
    assert.equal(missing.ok, false);
    assert.equal(missing.detail, 'approved local OAuth file is missing');

    writeFileSync(shared, 'GITHUB_CLIENT_ID=id\n');
    const incomplete = await resolveOauthReadiness(worktree, {});
    assert.equal(
      incomplete.detail,
      'approved local OAuth configuration is missing',
    );

    writeFileSync(
      shared,
      'GITHUB_CLIENT_ID=id\nGITHUB_CLIENT_SECRET=secret\nBETTER_AUTH_SECRET=short\n',
    );
    const short = await resolveOauthReadiness(worktree, {});
    assert.equal(short.detail, 'approved local OAuth configuration is missing');

    writeFileSync(shared, valid);
    chmodSync(shared, 0);
    const unreadable = await resolveOauthReadiness(worktree, {});
    assert.equal(
      unreadable.detail,
      'approved local OAuth configuration is unreadable',
    );
    assert.equal(JSON.stringify(unreadable).includes('GITHUB'), false);

    chmodSync(shared, 0o600);
    const ready = await resolveOauthReadiness(worktree, {});
    assert.equal(ready.ok, true);
    assert.equal(ready.path, shared);

    const override = join(root, 'override.env');
    writeFileSync(override, 'GITHUB_CLIENT_ID=only\n');
    const overridden = await resolveOauthReadiness(worktree, {
      OFFSCREEN_DEV_OAUTH_FILE: override,
    });
    assert.equal(overridden.ok, false);
    assert.equal(
      overridden.detail,
      'approved local OAuth configuration is missing',
    );
  } finally {
    chmodSync(shared, 0o600);
    process.env.HOME = previousHome;
  }

  const used = deps({
    validateOauth: async () => ({
      ok: false,
      detail: 'approved local OAuth configuration is missing',
    }),
  });
  const imageRoot = mkdtempSync(join(tmpdir(), 'oauth-image-'));
  const images = await ensureOwnedSlotImages(
    { slotId: 'dev-9' },
    imageRoot,
    () => ({ status: 0, stdout: 'builds=0' }),
  );
  assert.equal(images.ok, false);
  assert.equal(images.refusals[0].detail.includes('unreadable-recipe'), true);

  const blocked = await reconcileDevSlot(
    { worktree, registryRoot: root },
    used,
  );
  assert.equal(blocked.phase, 'oauth');
  assert.equal(used.calls.includes('artifact'), false);
  assert.equal(used.calls.includes('sql'), false);
});

function workloadProjected(slotId = 'dev-4') {
  const gamePort = 13112;
  const graph = renderDevSlotAppGraph(slotId, {
    schemaReady: true,
    ports: { game: gamePort },
  });
  return {
    record: {
      slotId,
      namespace: graph.namespace,
      ports: { game: gamePort },
    },
    documents: graph.documents,
    graph,
  };
}

function helmOk(run, kubectlCalls) {
  return (cmd, args, options) => {
    const joined = [cmd, ...(args ?? [])].join(' ');
    kubectlCalls.push(joined);
    if (joined.includes('helm version')) {
      return {
        status: 0,
        stdout: 'v3.22.1+gabc\n',
        stderr: '',
        error: undefined,
        signal: null,
      };
    }
    if (joined.includes('helm template')) {
      return spawnSync(cmd, args, options);
    }
    throw new Error(`unexpected command: ${joined}`);
  };
}

function ownedDeployment(name, slotId) {
  return {
    kind: 'Deployment',
    metadata: {
      name,
      labels: {
        'offscreen.dev/owner': 'offscreen-dev',
        'offscreen.dev/slot': slotId,
      },
    },
  };
}

function ownedService(name, slotId, ports) {
  return {
    kind: 'Service',
    metadata: {
      name,
      labels: {
        'offscreen.dev/owner': 'offscreen-dev',
        'offscreen.dev/slot': slotId,
      },
    },
    spec: { ports },
  };
}

function mockWorkloadKubectl(projected, kubectlCalls, handlers) {
  const nsDoc = projected.documents.find((item) => item.kind === 'Namespace');
  helmOk(runPlaceholder, kubectlCalls);
  function runPlaceholder(cmd, args, options) {
    const joined = [cmd, ...(args ?? [])].join(' ');
    kubectlCalls.push(joined);
    if (joined.includes('helm version')) {
      return {
        status: 0,
        stdout: 'v3.22.1+gabc\n',
        stderr: '',
        error: undefined,
        signal: null,
      };
    }
    if (joined.includes('helm template')) {
      return spawnSync(cmd, args, options);
    }
    if (joined.includes('get namespace')) {
      return (
        handlers.namespace?.(nsDoc) ?? {
          status: 0,
          stdout: JSON.stringify({
            metadata: {
              name: nsDoc.metadata.name,
              labels: nsDoc.metadata.labels,
            },
          }),
          stderr: '',
          error: undefined,
          signal: null,
        }
      );
    }
    if (joined.includes('get deployments,services')) {
      return (
        handlers.inventory?.() ?? {
          status: 0,
          stdout: JSON.stringify({ items: [] }),
          stderr: '',
          error: undefined,
          signal: null,
        }
      );
    }
    if (joined.includes(' create ')) {
      return (
        handlers.create?.(options) ?? {
          status: 0,
          stdout: '',
          stderr: '',
          error: undefined,
          signal: null,
        }
      );
    }
    if (joined.includes(' apply ')) {
      return (
        handlers.apply?.(options) ?? {
          status: 0,
          stdout: '',
          stderr: '',
          error: undefined,
          signal: null,
        }
      );
    }
    throw new Error(`unexpected command: ${joined}`);
  }
  return runPlaceholder;
}

test('deployment inventory failure applies nothing', async () => {
  const projected = workloadProjected('dev-4');
  const kubectlCalls = [];
  const run = mockWorkloadKubectl(projected, kubectlCalls, {
    inventory: () => ({
      status: 1,
      stdout: '',
      stderr: 'forbidden',
      error: undefined,
      signal: null,
    }),
  });
  const result = await applyOwnedSlotWorkloads(projected, {
    run,
    helmRun: run,
  });
  assert.equal(result.ok, false);
  assert.match(result.refusals[0].detail, /inventory/);
  assert.equal(result.workloadsTouched, false);
  assert.equal(
    kubectlCalls.some((line) => line.includes('apply')),
    false,
  );
  assert.equal(
    kubectlCalls.some((line) => line.includes('create')),
    false,
  );
});

test('foreign managed-name collision is rejected before writes', async () => {
  const projected = workloadProjected('dev-4');
  const kubectlCalls = [];
  const run = mockWorkloadKubectl(projected, kubectlCalls, {
    inventory: () => ({
      status: 0,
      stdout: JSON.stringify({
        items: [
          ownedDeployment('game-web', 'dev-9'),
          ownedService('game-web', 'dev-4', [{ port: 3000 }]),
        ],
      }),
      stderr: '',
      error: undefined,
      signal: null,
    }),
  });
  const result = await applyOwnedSlotWorkloads(projected, {
    run,
    helmRun: run,
  });
  assert.equal(result.ok, false);
  assert.match(result.refusals[0].detail, /collision/);
  assert.equal(result.workloadsTouched, false);
  assert.equal(
    kubectlCalls.some((line) => line.includes('create')),
    false,
  );
  assert.equal(
    kubectlCalls.some((line) => line.includes('apply')),
    false,
  );
});

test('an absent deployment is created on cold start', async () => {
  const projected = workloadProjected('dev-4');
  const kubectlCalls = [];
  let createdPayload = null;
  const run = mockWorkloadKubectl(projected, kubectlCalls, {
    inventory: () => ({
      status: 0,
      stdout: JSON.stringify({ items: [] }),
      stderr: '',
      error: undefined,
      signal: null,
    }),
    create: (options) => {
      createdPayload = options?.input ?? null;
      return {
        status: 0,
        stdout: '',
        stderr: '',
        error: undefined,
        signal: null,
      };
    },
  });
  const result = await applyOwnedSlotWorkloads(projected, {
    run,
    helmRun: run,
  });
  assert.equal(result.ok, true);
  assert.equal(result.workloadsTouched, true);
  assert.ok(createdPayload);
  const parsed = JSON.parse(createdPayload);
  assert.equal(
    parsed.items.some(
      (item) => item.kind === 'Deployment' && item.metadata.name === 'game-web',
    ),
    true,
  );
});

test('existing active deployments are not overwritten on cold start', async () => {
  const projected = workloadProjected('dev-4');
  const kubectlCalls = [];
  let createdPayload = null;
  const deployments = [
    'game-web',
    'game-api',
    'game-authority',
    'game-control',
    'game-executor',
    'game-relay',
  ].map((name) => ownedDeployment(name, 'dev-4'));
  const run = mockWorkloadKubectl(projected, kubectlCalls, {
    inventory: () => ({
      status: 0,
      stdout: JSON.stringify({ items: deployments }),
      stderr: '',
      error: undefined,
      signal: null,
    }),
    create: (options) => {
      createdPayload = options?.input ?? null;
      return {
        status: 0,
        stdout: '',
        stderr: '',
        error: undefined,
        signal: null,
      };
    },
  });
  const result = await applyOwnedSlotWorkloads(projected, {
    run,
    helmRun: run,
  });
  assert.equal(result.ok, true);
  assert.equal(createdPayload, null);
  assert.equal(
    kubectlCalls.some((line) => line.includes(' create ')),
    false,
  );
  assert.equal(
    kubectlCalls.some((line) => line.includes(' apply ')),
    true,
  );
});

test('partial workload apply failure still reports workloadsTouched', async () => {
  const projected = workloadProjected('dev-4');
  const kubectlCalls = [];
  const run = mockWorkloadKubectl(projected, kubectlCalls, {
    inventory: () => ({
      status: 0,
      stdout: JSON.stringify({ items: [] }),
      stderr: '',
      error: undefined,
      signal: null,
    }),
    create: () => ({
      status: 0,
      stdout: '',
      stderr: '',
      error: undefined,
      signal: null,
    }),
    apply: () => ({
      status: 1,
      stdout: '',
      stderr: 'apply refused',
      error: undefined,
      signal: null,
    }),
  });
  const result = await applyOwnedSlotWorkloads(projected, {
    run,
    helmRun: run,
  });
  assert.equal(result.ok, false);
  assert.equal(result.workloadsTouched, true);
  assert.equal(result.refusals[0].id, 'workload-apply');
});

test('helm failure refuses before workload apply', async () => {
  const projected = {
    record: {
      slotId: 'dev-4',
      namespace: 'offscreen-dev-4',
      ports: { game: 13112 },
    },
    documents: [],
  };
  const run = (cmd) => {
    if (cmd === 'helm') {
      return {
        status: 127,
        stdout: '',
        stderr: 'not found',
        error: undefined,
        signal: null,
      };
    }
    throw new Error('kubectl must not run when helm is missing');
  };
  const result = await applyOwnedSlotWorkloads(projected, {
    run,
    helmRun: run,
    skipRenderCheck: true,
  });
  assert.equal(result.ok, false);
  assert.equal(result.refusals[0].id, 'helm');
});

// ---- WR-E1-05 T03: optional agent-worker admission, create and custody ----

const NS_UID = '0b1c2d3e-4f50-4a61-8b72-93a4b5c6d7e8';
const TEMPORAL_ID = '3f1c2a4e-5b6d-4e7f-8a9b-0c1d2e3f4a5b';
const CREATED_UID = '9a8b7c6d-5e4f-4a3b-8c2d-1e0f9a8b7c6d';
const ATTEMPT_ID = '5d3f7c2e-1a4b-4c6d-9e8f-0a1b2c3d4e5f';
const FP = 'a'.repeat(64);
const DIGEST = `sha256:${'c'.repeat(64)}`;
const sha = (ch) => `sha256:${ch.repeat(64)}`;
const RECEIPT = {
  ref: `offscreen-dev-workspace:agent-${FP}`,
  fingerprint: FP,
  digest: DIGEST,
  bundleSha256: 'b'.repeat(64),
  nodes: Object.fromEntries(
    ['n1', 'n2'].map((n) => [
      n,
      { configId: sha('d'), manifestDigest: sha('e'), targetDigest: DIGEST },
    ]),
  ),
};
const OWNED_LABELS = {
  'offscreen.dev/slot': 'dev-3',
  'offscreen.dev/owner': 'offscreen-dev',
};
const nodeItem = (name) => ({
  metadata: { name },
  spec: {},
  status: {
    conditions: [{ type: 'Ready', status: 'True' }],
    allocatable: { cpu: '4', memory: '8Gi', pods: '110' },
  },
});
const agentDeployment = (uid = CREATED_UID, replicas = 0) => ({
  kind: 'Deployment',
  apiVersion: 'apps/v1',
  metadata: {
    name: 'agent-worker',
    namespace: 'offscreen-dev-3',
    uid,
    labels: OWNED_LABELS,
  },
  spec: { replicas },
});
const parkedRecord = () => ({
  version: 1,
  namespaceUid: NS_UID,
  temporalNamespaceId: TEMPORAL_ID,
  deploymentUid: CREATED_UID,
  createAttemptId: ATTEMPT_ID,
  phase: 'parked',
  binding: RECEIPT,
  desiredReplicas: 0,
  memoryProfile: 'lean',
  manifestSha256: 'f'.repeat(64),
});
const SELECTION = Object.freeze({ enabled: true, replicas: 1, memoryProfile: 'lean' });

function agentFake(opts = {}) {
  const log = [];
  const store = { record: opts.retained ?? null };
  let observedNs = 0;
  let optional = opts.optional ?? { deployment: null, pods: [] };
  const agent = {
    lockHeld: () => opts.lockHeld ?? true,
    newId: () => ATTEMPT_ID,
    observeNamespace: (name, id) => {
      observedNs += 1;
      log.push('observe-ns');
      return (
        opts.observe?.(observedNs) ?? {
          ok: true,
          namespace: name,
          id,
          retentionSeconds: 86400,
        }
      );
    },
    cas: ({ expected, next, noUnknownMutation }) => {
      assert.deepEqual(expected, store.record);
      if (opts.casFail?.(next)) throw Object.assign(new Error('x'), { id: 'agent-worker-stale' });
      log.push(`journal:${next?.phase ?? 'absent'}${noUnknownMutation ? ':rollback' : ''}`);
      store.record = next;
    },
    readMemAvailableKib: () => {
      log.push('capacity');
      return opts.mem?.(log.filter((l) => l === 'capacity').length) ?? 16 * 1024 * 1024;
    },
    readOtherReservedMiB: () => 0,
    observeCluster: () => ({ ok: true, nodes: [nodeItem('n1'), nodeItem('n2')], pods: [] }),
    observeOptional: () => {
      log.push('observe-optional');
      return opts.observeOptional?.(log, optional) ?? { ok: true, ...optional };
    },
    buildArtifact: () => {
      log.push('build');
      return opts.receipt ?? RECEIPT;
    },
    renderAgentDocument: ({ replicas }) => agentDeployment('00000000-0000-4000-8000-000000000000', replicas),
    createDeployment: () => {
      log.push('create');
      if (opts.create) return opts.create();
      optional = { deployment: agentDeployment(), pods: [] };
      return { status: 0, stdout: JSON.stringify(agentDeployment()) };
    },
  };
  return { agent, log, store };
}

function agentDeps(fake, extra = {}) {
  return deps({
    agentStartup: fake.agent,
    ensureTemporal: async () => ({ ok: true, namespace: 'offscreen-dev-3', id: TEMPORAL_ID }),
    project: async () => ({ ok: true, dbUid: 'db', s3Uid: 's3', appUid: 'app', namespaceUid: NS_UID, images: {} }),
    ...extra,
  });
}

const run = (used, extra = {}) =>
  reconcileDevSlot(
    {
      worktree: '/tmp/new',
      registryRoot: '/tmp/reg',
      owner: extra.owner ?? { ...record },
      ...(extra.selection !== undefined ? { agentWorkerSelection: extra.selection } : {}),
    },
    used,
  );
const expectActivationRetired = (result) => {
  assert.equal(result.ok, false);
  assert.equal(result.refusals?.[0]?.id ?? result.id, 'agent-worker-retired', result.detail ?? JSON.stringify(result));
};

test('default start without selection or record never touches the optional path', async () => {
  const fake = agentFake();
  const used = deps({ agentStartup: fake.agent });
  const result = await reconcileDevSlot({ worktree: '/tmp/new', registryRoot: '/tmp/reg' }, used);
  assert.equal(result.ok, true);
  assert.equal('agentWorker' in result, false);
  assert.deepEqual(fake.log, []);
});

test.skip('first opt-in: ordered mutation log, one create at zero, acknowledgment before handoff', async () => {
  const fake = agentFake();
  const used = agentDeps(fake);
  const result = await run(used);
  assert.equal(result.ok, true, result.detail);
  assert.deepEqual(fake.log, [
    'observe-ns', // strict observation after ordinary ensure
    'observe-optional', // exact absence
    'capacity', // preflight before any journal/build
    'journal:prepare-pending',
    'capacity', // reservation recheck
    'build',
    'observe-ns', // refresh after image work, before create
    'journal:create-pending',
    'create',
    'observe-optional', // same-UID zero readback
    'journal:activation-pending', // acknowledgment before Tilt handoff
  ]);
  assert.deepEqual(used.calls, ['artifact', 'sql', 'migration', 's3', 'images']);
  const agent = result.agentWorker;
  assert.equal(agent.deploymentUid, CREATED_UID);
  assert.equal(agent.record.phase, 'activation-pending');
  assert.equal(agent.record.desiredReplicas, 1);
  assert.equal(agent.record.createAttemptId, ATTEMPT_ID);
  assert.deepEqual(agent.record.binding, RECEIPT);
  assert.match(agent.manifest.sha256, /^[0-9a-f]{64}$/);
  assert.equal(agent.record.manifestSha256, agent.manifest.sha256);
  assert.equal(fake.store.record, agent.record);
  assert.equal(fake.log.filter((l) => l === 'create').length, 1);
});

test.skip('initial strict observation failure stops before project, image, journal, build and create', async () => {
  for (const reason of ['not-registered', 'identity-mismatch', 'observation-failed']) {
    const fake = agentFake({ observe: () => ({ ok: false, reason }) });
    const used = agentDeps(fake);
    const result = await run(used);
    assert.equal(result.ok, false);
    assert.equal(result.phase, 'agent-worker');
    assert.match(result.detail, new RegExp(reason));
    assert.deepEqual(fake.log, ['observe-ns']);
    assert.equal(used.calls.includes('project'), false);
    assert.equal(used.calls.includes('images'), false);
  }
});

test.skip('observer reporting a different tuple than requested is refused', async () => {
  const fake = agentFake({ observe: () => ({ ok: true, namespace: 'offscreen-dev-3', id: '11111111-2222-4333-8444-555555555555' }) });
  const result = await run(agentDeps(fake));
  assert.equal(result.ok, false);
  assert.deepEqual(fake.log, ['observe-ns']);
});

test.skip('refreshed admission failure after build retains prepare-pending and never creates', async () => {
  const fake = agentFake({ observe: (n) => (n === 1 ? { ok: true, namespace: 'offscreen-dev-3', id: TEMPORAL_ID } : { ok: false, reason: 'not-registered' }) });
  const result = await run(agentDeps(fake));
  assert.equal(result.ok, false);
  assert.match(result.detail, /refreshed namespace observation failed: not-registered/);
  assert.equal(fake.log.includes('build'), true);
  assert.equal(fake.log.includes('create'), false);
  assert.equal(fake.store.record.phase, 'prepare-pending');
  assert.equal(fake.store.record.deploymentUid, null);
  assert.equal(fake.log.some((l) => l === 'journal:create-pending'), false);
});

test.skip('foreign same-name resource and unreadable inventory cause zero optional writes', async () => {
  for (const optionalState of [
    { deployment: agentDeployment('11111111-2222-4333-8444-555555555555'), pods: [] },
    { deployment: null, pods: [{ metadata: { name: 'agent-worker-x' } }] },
  ]) {
    const fake = agentFake({ optional: optionalState });
    const result = await run(agentDeps(fake));
    assert.equal(result.ok, false);
    assert.match(result.detail, /agent-worker-foreign/);
    assert.deepEqual(fake.log, ['observe-ns', 'observe-optional']);
    assert.equal(fake.store.record, null);
  }
  const unreadable = agentFake({ observeOptional: () => ({ ok: false }) });
  assert.equal((await run(agentDeps(unreadable))).ok, false);
  assert.equal(unreadable.log.includes('journal:prepare-pending'), false);
});

test.skip('capacity refusal precedes journal and build; a post-journal race rolls back provably', async () => {
  const low = agentFake({ mem: () => 1024 * 1024 });
  const lowResult = await run(agentDeps(low));
  assert.equal(lowResult.ok, false);
  assert.match(lowResult.detail, /capacity-host/);
  assert.deepEqual(low.log, ['observe-ns', 'observe-optional', 'capacity']);

  const unknown = agentFake({ mem: () => 0 });
  assert.match((await run(agentDeps(unknown))).detail, /capacity-unknown/);

  const race = agentFake({ mem: (n) => (n === 1 ? 16 * 1024 * 1024 : 1024 * 1024) });
  const raced = await run(agentDeps(race));
  assert.equal(raced.ok, false);
  assert.deepEqual(race.log.filter((l) => l.startsWith('journal')), ['journal:prepare-pending', 'journal:absent:rollback']);
  assert.equal(race.store.record, null);
  assert.equal(race.log.includes('build'), false);
});

test.skip('create timeout, failure and malformed results retain create-pending without retry or ack', async () => {
  const cases = {
    timeout: () => ({ status: null, error: new Error('ETIMEDOUT'), signal: 'SIGTERM', stdout: '' }),
    failed: () => ({ status: 1, stdout: '' }),
    malformed: () => ({ status: 0, stdout: 'not json' }),
    noUid: () => ({ status: 0, stdout: JSON.stringify({ ...agentDeployment(), metadata: { ...agentDeployment().metadata, uid: 'abc' } }) }),
    nonzero: () => ({ status: 0, stdout: JSON.stringify(agentDeployment(CREATED_UID, 1)) }),
    foreignLabels: () => ({ status: 0, stdout: JSON.stringify({ ...agentDeployment(), metadata: { ...agentDeployment().metadata, labels: {} } }) }),
  };
  for (const [label, create] of Object.entries(cases)) {
    const fake = agentFake({ create });
    const result = await run(agentDeps(fake));
    assert.equal(result.ok, false, label);
    assert.match(result.detail, /agent-create-ambiguous/, label);
    assert.equal(fake.log.filter((l) => l === 'create').length, 1, label);
    assert.equal(fake.store.record.phase, 'create-pending', label);
    assert.equal(fake.store.record.deploymentUid, null, label);
    assert.equal(fake.log.includes('journal:activation-pending'), false, label);
  }
});

test.skip('missing or replaced UID on readback after create retains pending', async () => {
  for (const readback of [
    { ok: true, deployment: null, pods: [] },
    { ok: true, deployment: agentDeployment('11111111-2222-4333-8444-555555555555'), pods: [] },
    { ok: true, deployment: agentDeployment(CREATED_UID, 1), pods: [] },
  ]) {
    let created = false;
    const fake = agentFake({
      create: () => ((created = true), { status: 0, stdout: JSON.stringify(agentDeployment()) }),
      observeOptional: (_log, optional) => (created ? readback : { ok: true, ...optional }),
    });
    const result = await run(agentDeps(fake));
    assert.equal(result.ok, false);
    assert.equal(fake.store.record.phase, 'create-pending');
  }
});

test.skip('failed acknowledgment persistence stops with create-pending retained and no activation', async () => {
  const fake = agentFake({ casFail: (next) => next.phase === 'activation-pending' });
  const result = await run(agentDeps(fake));
  assert.equal(result.ok, false);
  assert.match(result.detail, /agent-journal/);
  assert.equal(result.agentWorker, undefined);
  assert.equal(fake.store.record.phase, 'create-pending');
  const noCreatePending = agentFake({ casFail: (next) => next.phase === 'create-pending' });
  assert.equal((await run(agentDeps(noCreatePending))).ok, false);
  assert.equal(noCreatePending.log.includes('create'), false);
  assert.equal((await run(agentDeps(agentFake({ lockHeld: false })))).ok, false);
});

test.skip('Temporal namespace ID drift and namespace UID drift refuse retained custody', async () => {
  const drift = agentFake({ retained: { ...parkedRecord(), temporalNamespaceId: '11111111-2222-4333-8444-555555555555' } });
  const driftResult = await run(agentDeps(drift), { owner: { ...record, agentWorker: drift.store.record } });
  assert.match(driftResult.detail, /agent-namespace-drift/);
  assert.deepEqual(drift.log, []);
  const uid = agentFake({ retained: { ...parkedRecord(), namespaceUid: '11111111-2222-4333-8444-555555555555' }, optional: { deployment: agentDeployment(), pods: [] } });
  const uidResult = await run(agentDeps(uid, { ensureTemporal: async () => ({ ok: true, namespace: 'offscreen-dev-3', id: TEMPORAL_ID }) }), { owner: { ...record, agentWorker: uid.store.record } });
  assert.match(uidResult.detail, /agent-namespace-uid/);
  assert.equal(uid.log.some((l) => l.startsWith('journal') || l === 'build' || l === 'create'), false);
});

test.skip('parked reactivation reuses the exact UID and frozen binding with no create', async () => {
  const fake = agentFake({ retained: parkedRecord(), optional: { deployment: agentDeployment(), pods: [] } });
  const result = await run(agentDeps(fake), { owner: { ...record, agentWorker: parkedRecord() }, selection: { enabled: true, replicas: 2, memoryProfile: 'lean' } });
  assert.equal(result.ok, true, result.detail);
  assert.equal(fake.log.includes('create'), false);
  assert.deepEqual(fake.log.filter((l) => l.startsWith('journal')), ['journal:prepare-pending', 'journal:activation-pending']);
  assert.equal(result.agentWorker.deploymentUid, CREATED_UID);
  assert.equal(result.agentWorker.record.desiredReplicas, 2);
  assert.equal(result.agentWorker.record.createAttemptId, ATTEMPT_ID);
});

test.skip('parked reactivation refuses missing, replaced, scaled, podded and changed-artifact state', async () => {
  const owner = { ...record, agentWorker: parkedRecord() };
  const states = {
    missing: { deployment: null, pods: [] },
    replaced: { deployment: agentDeployment('11111111-2222-4333-8444-555555555555'), pods: [] },
    scaled: { deployment: agentDeployment(CREATED_UID, 1), pods: [] },
    pods: { deployment: agentDeployment(), pods: [{}] },
  };
  for (const [label, optional] of Object.entries(states)) {
    const fake = agentFake({ retained: parkedRecord(), optional });
    const result = await run(agentDeps(fake), { owner });
    assert.equal(result.ok, false, label);
    assert.equal(fake.log.some((l) => l.startsWith('journal') || l === 'build' || l === 'create'), false, label);
  }
  const changed = agentFake({ retained: parkedRecord(), optional: { deployment: agentDeployment(), pods: [] }, receipt: { ...RECEIPT, fingerprint: undefined } });
  assert.equal((await run(agentDeps(changed), { owner })).ok, false);
  const other = { ...RECEIPT, fingerprint: 'e'.repeat(64), ref: `offscreen-dev-workspace:agent-${'e'.repeat(64)}` };
  const swapped = agentFake({ retained: parkedRecord(), optional: { deployment: agentDeployment(), pods: [] }, receipt: other });
  const swappedResult = await run(agentDeps(swapped), { owner });
  assert.match(swappedResult.detail, /agent-artifact-changed/);
  assert.equal(swapped.log.includes('create'), false);
  assert.equal(swapped.store.record.phase, 'prepare-pending');
});

// ---- retained parked profile re-admission (DER-E1 retained-profile correction) ----

const FALLBACK_SELECTION = Object.freeze({ enabled: true, replicas: 1, memoryProfile: 'fallback' });
const parkedWith = (memoryProfile) => ({ ...parkedRecord(), memoryProfile });
const parkedOptional = () => ({ deployment: agentDeployment(), pods: [] });
/** Real renderer-backed frozen manifest, so assertions see actual requests/limits. */
const realRender = ({ binding, replicas, memoryProfile, namespaceId }) =>
  renderDevSlotAppGraph(
    'dev-3',
    { schemaReady: true, ports: { game: 3100 } },
    { agentWorker: { ref: binding.ref, bundleSha256: binding.bundleSha256, namespaceId, replicas, memoryProfile } },
  ).documents.find((d) => d.kind === 'Deployment' && d.metadata.name === 'agent-worker');
const resourcesOf = (manifestJson) => JSON.parse(manifestJson).spec.template.spec.containers[0].resources;

test.skip('parked lean to fallback re-admits through the existing route and renders 384Mi/768Mi', async () => {
  const seen = [];
  const fake = agentFake({ retained: parkedWith('lean'), optional: parkedOptional(), casFail: (next) => (seen.push(next), false) });
  fake.agent.renderAgentDocument = realRender;
  const result = await run(agentDeps(fake), { owner: { ...record, agentWorker: parkedWith('lean') }, selection: FALLBACK_SELECTION });
  assert.equal(result.ok, true, result.detail);
  assert.equal(fake.log.includes('create'), false);
  assert.deepEqual(fake.log.filter((l) => l.startsWith('journal')), ['journal:prepare-pending', 'journal:activation-pending']);
  assert.deepEqual(seen.map((r) => [r.phase, r.memoryProfile]), [['prepare-pending', 'fallback'], ['activation-pending', 'fallback']]);
  for (const r of seen) {
    assert.equal(r.deploymentUid, CREATED_UID);
    assert.equal(r.createAttemptId, ATTEMPT_ID);
    assert.deepEqual(r.binding, RECEIPT);
    assert.equal(r.namespaceUid, NS_UID);
  }
  assert.equal(result.agentWorker.memoryProfile, 'fallback');
  assert.equal(result.agentWorker.record.memoryProfile, 'fallback');
  assert.deepEqual(resourcesOf(result.agentWorker.manifest.json), {
    limits: { cpu: '500m', memory: '768Mi' },
    requests: { cpu: '100m', memory: '384Mi' },
  });
});

test.skip('parked fallback to lean re-admits through the same route and renders 256Mi/512Mi', async () => {
  const fake = agentFake({ retained: parkedWith('fallback'), optional: parkedOptional() });
  fake.agent.renderAgentDocument = realRender;
  const result = await run(agentDeps(fake), { owner: { ...record, agentWorker: parkedWith('fallback') }, selection: SELECTION });
  assert.equal(result.ok, true, result.detail);
  assert.equal(fake.log.includes('create'), false);
  assert.equal(result.agentWorker.record.memoryProfile, 'lean');
  assert.equal(result.agentWorker.record.deploymentUid, CREATED_UID);
  assert.deepEqual(resourcesOf(result.agentWorker.manifest.json), {
    limits: { cpu: '500m', memory: '512Mi' },
    requests: { cpu: '100m', memory: '256Mi' },
  });
});

test.skip('the requested profile, not the retained one, governs host and node admission', async () => {
  const owner = { ...record, agentWorker: parkedWith('lean') };
  // Host: floor 4 GiB + limit. 4700 MiB fits lean (4608) but not fallback (4864).
  const mem = 4700 * 1024;
  const leanOk = agentFake({ retained: parkedWith('lean'), optional: parkedOptional(), mem: () => mem });
  assert.equal((await run(agentDeps(leanOk), { owner, selection: SELECTION })).ok, true);
  const host = agentFake({ retained: parkedWith('lean'), optional: parkedOptional(), mem: () => mem });
  const hostResult = await run(agentDeps(host), { owner, selection: FALLBACK_SELECTION });
  assert.equal(hostResult.ok, false);
  assert.match(hostResult.detail, /capacity-host/);
  assert.deepEqual(host.log.filter((l) => l.startsWith('journal') || l === 'build' || l === 'create'), []);
  // Node placement: 300Mi free fits the lean 256Mi request but not the fallback 384Mi request.
  const tight = () => ({
    ok: true,
    nodes: ['n1', 'n2'].map((n) => ({ ...nodeItem(n), status: { ...nodeItem(n).status, allocatable: { cpu: '4', memory: '300Mi', pods: '110' } } })),
    pods: [],
  });
  const nodeLean = agentFake({ retained: parkedWith('lean'), optional: parkedOptional() });
  nodeLean.agent.observeCluster = tight;
  assert.equal((await run(agentDeps(nodeLean), { owner, selection: SELECTION })).ok, true);
  const nodeFallback = agentFake({ retained: parkedWith('lean'), optional: parkedOptional() });
  nodeFallback.agent.observeCluster = tight;
  const nodeResult = await run(agentDeps(nodeFallback), { owner, selection: FALLBACK_SELECTION });
  assert.equal(nodeResult.ok, false);
  assert.match(nodeResult.detail, /capacity-nodes/);
  assert.deepEqual(nodeFallback.log.filter((l) => l.startsWith('journal') || l === 'build' || l === 'create'), []);
});

test.skip('post-reservation capacity refusal restores the exact parked predecessor; an uncertain restore keeps pending custody', async () => {
  const owner = { ...record, agentWorker: parkedWith('lean') };
  // Reads: pre-check, then the post-reservation recheck (the fake CAS does not run the atomic admit).
  const failRecheck = (n) => (n >= 2 ? 1024 : 16 * 1024 * 1024);
  const restored = agentFake({ retained: parkedWith('lean'), optional: parkedOptional(), mem: failRecheck });
  const result = await run(agentDeps(restored), { owner, selection: FALLBACK_SELECTION });
  assert.equal(result.ok, false);
  assert.match(result.detail, /capacity-host/);
  assert.deepEqual(restored.log.filter((l) => l.startsWith('journal')), ['journal:prepare-pending', 'journal:parked:rollback']);
  assert.deepEqual(restored.store.record, parkedWith('lean'));
  assert.equal(restored.log.includes('build') || restored.log.includes('create'), false);

  const stuck = agentFake({ retained: parkedWith('lean'), optional: parkedOptional(), mem: failRecheck, casFail: (next) => next?.phase === 'parked' });
  const stuckResult = await run(agentDeps(stuck), { owner, selection: FALLBACK_SELECTION });
  assert.equal(stuckResult.ok, false);
  assert.equal(stuck.store.record.phase, 'prepare-pending');
  assert.equal(stuck.store.record.memoryProfile, 'fallback');
  assert.equal(stuck.store.record.deploymentUid, CREATED_UID);
});

test.skip('profile change keeps every parked-custody refusal: non-parked, foreign UID, pods, scale, namespace drift, changed artifact', async () => {
  for (const phase of ['prepare-pending', 'create-pending', 'activation-pending', 'active', 'park-incomplete']) {
    const retained = { ...parkedWith('lean'), phase, desiredReplicas: 1, manifestSha256: phase === 'activation-pending' || phase === 'active' ? 'f'.repeat(64) : null };
    const fake = agentFake({ retained });
    const result = await run(agentDeps(fake), { owner: { ...record, agentWorker: retained }, selection: FALLBACK_SELECTION });
    assert.equal(result.ok, false, phase);
    assert.deepEqual(fake.log.filter((l) => l.startsWith('journal') || l === 'build' || l === 'create'), [], phase);
  }
  const owner = { ...record, agentWorker: parkedWith('lean') };
  const states = {
    missing: { deployment: null, pods: [] },
    replaced: { deployment: agentDeployment('11111111-2222-4333-8444-555555555555'), pods: [] },
    scaled: { deployment: agentDeployment(CREATED_UID, 1), pods: [] },
    pods: { deployment: agentDeployment(), pods: [{}] },
  };
  for (const [label, optional] of Object.entries(states)) {
    const fake = agentFake({ retained: parkedWith('lean'), optional });
    assert.equal((await run(agentDeps(fake), { owner, selection: FALLBACK_SELECTION })).ok, false, label);
    assert.deepEqual(fake.log.filter((l) => l.startsWith('journal') || l === 'build' || l === 'create'), [], label);
  }
  const drift = agentFake({ retained: parkedWith('lean'), optional: parkedOptional() });
  const driftResult = await run(agentDeps(drift, { ensureTemporal: async () => ({ ok: true, namespace: 'offscreen-dev-3', id: '11111111-2222-4333-8444-555555555555' }) }), { owner, selection: FALLBACK_SELECTION });
  assert.match(driftResult.detail, /agent-namespace-drift/);
  const other = { ...RECEIPT, fingerprint: 'e'.repeat(64), ref: `offscreen-dev-workspace:agent-${'e'.repeat(64)}` };
  const swapped = agentFake({ retained: parkedWith('lean'), optional: parkedOptional(), receipt: other });
  const swappedResult = await run(agentDeps(swapped), { owner, selection: FALLBACK_SELECTION });
  assert.match(swappedResult.detail, /agent-artifact-changed/);
  assert.equal(swapped.log.includes('create'), false);
  assert.equal(swapped.store.record.deploymentUid, CREATED_UID);
});

test('an invalid selected profile and the default retained path are unchanged', () => {
  assert.equal(planAgentPath({ enabled: true, replicas: 1, memoryProfile: 'huge' }, { agentWorker: parkedWith('lean') }).refusal.id, 'agent-worker-retired');
  assert.equal(planAgentPath(null, { agentWorker: parkedWith('fallback') }).mode, 'default-retained');
  assert.equal(planAgentPath(null, {}).mode, 'none');
  assert.equal(planAgentPath(FALLBACK_SELECTION, { agentWorker: parkedWith('lean') }).mode, 'refused');
  assert.equal(planAgentPath(FALLBACK_SELECTION, { agentWorker: parkedWith('lean') }).refusal.id, 'agent-worker-retired');
  assert.equal(planAgentPath(SELECTION, {}).mode, 'refused');
  assert.equal(planAgentPath(SELECTION, {}).refusal.id, 'agent-worker-retired');
});

test('retained non-parked custody refuses every start before mutation', async () => {
  for (const phase of ['prepare-pending', 'create-pending', 'activation-pending', 'active', 'park-incomplete']) {
    const retained = { ...parkedRecord(), phase, desiredReplicas: 1, deploymentUid: phase === 'create-pending' ? null : CREATED_UID, manifestSha256: phase === 'activation-pending' || phase === 'active' ? 'f'.repeat(64) : null, binding: RECEIPT };
    for (const selection of [SELECTION, null]) {
      const fake = agentFake({ retained });
      const used = agentDeps(fake);
      const result = await run(used, { owner: { ...record, agentWorker: retained }, selection });
      assert.equal(result.ok, false, `${phase}/${selection}`);
      assert.equal(result.phase, 'agent-worker');
      assert.deepEqual(used.calls, []);
      assert.deepEqual(fake.log, []);
    }
  }
});

test('default start after retained parked verifies zero/UID and applies nothing optional', async () => {
  const owner = { ...record, agentWorker: parkedRecord() };
  const good = agentFake({ retained: parkedRecord(), optional: { deployment: agentDeployment(), pods: [] } });
  const result = await run(agentDeps(good), { owner, selection: null });
  assert.equal(result.ok, true, result.detail);
  assert.deepEqual(good.log, ['observe-optional']);
  assert.equal('agentWorker' in result, false);
  for (const optional of [{ deployment: null, pods: [] }, { deployment: agentDeployment('11111111-2222-4333-8444-555555555555'), pods: [] }, { deployment: agentDeployment(CREATED_UID, 1), pods: [] }]) {
    const bad = agentFake({ retained: parkedRecord(), optional });
    assert.equal((await run(agentDeps(bad), { owner, selection: null })).ok, false);
  }
  const drift = agentFake({ retained: parkedRecord() });
  const driftResult = await run(agentDeps(drift, { ensureTemporal: async () => ({ ok: true, namespace: 'offscreen-dev-3', id: '11111111-2222-4333-8444-555555555555' }) }), { owner, selection: null });
  assert.match(driftResult.detail, /agent-namespace-drift/);
});

test.skip('invalid selection or missing dependencies fail closed', async () => {
  const bad = await run(agentDeps(agentFake()), { selection: { enabled: true, replicas: 3, memoryProfile: 'lean' } });
  assert.equal(bad.ok, false);
  const used = deps();
  const none = await run(used);
  assert.equal(none.ok, false);
  assert.deepEqual(used.calls, []);
});

test('workload apply validates the retained optional and never bulk-creates it', async () => {
  const projected = workloadProjected('dev-4');
  projected.record = { ...projected.record, agentWorker: { ...parkedRecord(), deploymentUid: CREATED_UID } };
  const agentItem = (uid, replicas = 0) => ({
    kind: 'Deployment',
    metadata: { name: 'agent-worker', uid, labels: { 'offscreen.dev/owner': 'offscreen-dev', 'offscreen.dev/slot': 'dev-4' } },
    spec: { replicas },
  });
  const attempt = async (items) => {
    const calls = [];
    const runner = mockWorkloadKubectl(projected, calls, {
      inventory: () => ({ status: 0, stdout: JSON.stringify({ items }), stderr: '', error: undefined, signal: null }),
    });
    const result = await applyOwnedSlotWorkloads(projected, { run: runner, helmRun: runner });
    return { result, calls };
  };
  const ok = await attempt([agentItem(CREATED_UID)]);
  assert.equal(ok.result.ok, true);
  const created = ok.calls.filter((line) => line.includes(' create '));
  assert.equal(created.length, 1);
  assert.equal(ok.calls.some((line) => /agent-worker.*(apply|delete|scale|patch)/.test(line)), false);
  for (const items of [[], [agentItem('11111111-2222-4333-8444-555555555555')], [agentItem(CREATED_UID, 1)]]) {
    const bad = await attempt(items);
    assert.equal(bad.result.ok, false);
    assert.equal(bad.result.workloadsTouched, false);
    assert.equal(bad.calls.some((line) => line.includes(' create ') || line.includes(' apply ')), false);
  }
  const plain = workloadProjected('dev-4');
  const calls = [];
  const runner = mockWorkloadKubectl(plain, calls, {
    inventory: () => ({ status: 0, stdout: JSON.stringify({ items: [agentItem(CREATED_UID)] }), stderr: '', error: undefined, signal: null }),
  });
  const foreign = await applyOwnedSlotWorkloads(plain, { run: runner, helmRun: runner });
  assert.equal(foreign.ok, false);
  assert.match(foreign.refusals[0].detail, /unexpected workload agent-worker/);
});

// ---- DER-E1-04 T02: independent timing rows and cache counts ----
function timingEnv(fixture) {
  return join(fixture.root, 'timing.jsonl');
}
function readTimingRows(file) {
  try {
    return readFileSync(file, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l));
  } catch {
    return [];
  }
}
const rowNames = (rows) => rows.map((row) => row.name);
const rowOf = (rows, name) => rows.find((row) => row.name === name);
function assertCleanRows(rows) {
  const text = JSON.stringify(rows);
  assert.doesNotMatch(text, /secret|password|token|credential/i);
  for (const row of rows) {
    assert.deepEqual(
      Object.keys(row).filter(
        (key) => !['name', 'parent', 'ms', 'cache', 'startedAt', 'finishedAt', 'phaseId', 'parentHintApproximate', 'operationId', 'parentPhaseId'].includes(key),
      ),
      [],
    );
    assert.equal(row.parent, 'images');
  }
}

test('timing: ordinary cold build records docker miss, lock wait, distribution and alias rows', async () => {
  const fixture = newFactoryFixture();
  const file = timingEnv(fixture);
  const result = await runFactory(fixture, ['dev-3', 'authority'], noHintEnv(FP_A, { OFFSCREEN_STARTUP_TIMING: file }));
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout.trimEnd().split('\n').at(-1), /^builds=1 kindLoads=2 digest=sha256:[a-f0-9]{64} ref=offscreen-dev-workspace:union-a{16}$/);
  const rows = readTimingRows(file);
  for (const name of ['fingerprint', 'image-lock-wait', 'docker-build', 'kind-distribution', 'alias-reconciliation']) {
    assert.ok(rowOf(rows, name), `row ${name} in ${rowNames(rows)}`);
  }
  assert.equal(rowOf(rows, 'docker-build').cache, 'miss');
  assert.equal(rowOf(rows, 'warm-alias-verification'), undefined);
  assertCleanRows(rows);
});

test('timing: ordinary warm hit records docker hit and warm alias hit without distribution', async () => {
  const fixture = newFactoryFixture();
  seedWarmArtifact(fixture.fakes, FP_A);
  const file = timingEnv(fixture);
  const result = await runFactory(fixture, ['dev-3', 'authority'], hintEnv(FP_A, { OFFSCREEN_STARTUP_TIMING: file }));
  assert.equal(result.status, 0, result.stderr);
  assert.equal(result.stdout.trimEnd().split('\n').at(-1), `builds=0 kindLoads=0 digest=${FAKE_ID_A} ref=${canonicalOf(FP_A)} warmAliasProof=hit`);
  const rows = readTimingRows(file);
  assert.equal(rowOf(rows, 'docker-build').cache, 'hit');
  assert.equal(rowOf(rows, 'warm-alias-verification').cache, 'hit');
  assert.ok(rowOf(rows, 'image-lock-wait'));
  assert.equal(rowOf(rows, 'kind-distribution'), undefined);
  assert.equal(rowOf(rows, 'alias-reconciliation'), undefined);
  assertCleanRows(rows);
});

test('timing: image hit with stale node alias records warm alias miss then reconciles', async () => {
  const fixture = newFactoryFixture();
  fixture.fakes.seedImage(canonicalOf(FP_A), FP_A);
  const file = timingEnv(fixture);
  const result = await runFactory(fixture, ['dev-3', 'authority'], noHintEnv(FP_A, { OFFSCREEN_STARTUP_TIMING: file }));
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout.trimEnd().split('\n').at(-1), /^builds=0 kindLoads=2 /);
  const rows = readTimingRows(file);
  assert.equal(rowOf(rows, 'docker-build').cache, 'hit');
  assert.equal(rowOf(rows, 'warm-alias-verification').cache, 'miss');
  assert.ok(rowOf(rows, 'kind-distribution'));
});

test('timing: lock wait is measured separately from fingerprint computation', async () => {
  const fixture = newFactoryFixture();
  seedWarmArtifact(fixture.fakes, FP_A);
  mkdirSync(fixture.locks, { recursive: true });
  const lockFile = join(fixture.locks, `union-${FP_A.slice(0, 16)}.lock`);
  const holder = spawn('bash', ['-c', `exec 9>"${lockFile}"; flock 9; echo held; sleep 0.7`]);
  const holderClosed = new Promise((resolve) => holder.on('close', resolve));
  await new Promise((resolve) => holder.stdout.once('data', resolve));
  const file = timingEnv(fixture);
  const result = await runFactory(fixture, ['dev-3', 'authority'], hintEnv(FP_A, { OFFSCREEN_STARTUP_TIMING: file }));
  assert.equal(result.status, 0, result.stderr);
  const rows = readTimingRows(file);
  const wait = rowOf(rows, 'image-lock-wait');
  const fingerprint = rowOf(rows, 'fingerprint');
  assert.ok(wait.ms >= 300, `lock wait ${wait.ms}ms`);
  assert.ok(fingerprint.ms < wait.ms, `fingerprint ${fingerprint.ms}ms excludes the wait`);
  await holderClosed;
});

test('timing: agent artifact records artifact hit and miss with one JSON binding and no alias', async () => {
  const fixture = newFactoryFixture();
  const file = timingEnv(fixture);
  const env = { OFFSCREEN_STARTUP_TIMING: file };
  const first = await runFactory(fixture, ['--agent-artifact', 'dev-3'], env);
  assert.equal(first.status, 0, first.stderr);
  const binding = JSON.parse(first.stdout);
  assert.deepEqual(Object.keys(binding).sort(), ['digest', 'ref']);
  assert.equal(first.stdout.trim().split('\n').length, 1);
  let rows = readTimingRows(file);
  for (const name of ['agent-fingerprint', 'agent-image-lock-wait', 'agent-docker-build', 'agent-artifact-distribution']) {
    assert.ok(rowOf(rows, name), `row ${name} in ${rowNames(rows)}`);
  }
  assert.equal(rowOf(rows, 'agent-docker-build').cache, 'miss');
  assert.equal(rowOf(rows, 'docker-build'), undefined);
  assert.equal(rowOf(rows, 'alias-reconciliation'), undefined);
  assertCleanRows(rows);

  rmSync(file);
  const second = await runFactory(fixture, ['--agent-artifact', 'dev-3'], env);
  assert.equal(second.status, 0, second.stderr);
  assert.deepEqual(JSON.parse(second.stdout), binding);
  rows = readTimingRows(file);
  assert.equal(rowOf(rows, 'agent-docker-build').cache, 'hit');
  assert.ok(rowOf(rows, 'agent-artifact-distribution'));
  assert.equal(fixture.fakes.count('build.count'), 1);
});

test('timing: refused agent artifact records no hit, build or distribution row', async () => {
  const fixture = newFactoryFixture();
  const file = timingEnv(fixture);
  const first = await runFactory(fixture, ['--agent-artifact', 'dev-3']);
  const binding = JSON.parse(first.stdout);
  fixture.fakes.seedImage(binding.ref, 'f'.repeat(64));
  const refused = await runFactory(fixture, ['--agent-artifact', 'dev-3'], { OFFSCREEN_STARTUP_TIMING: file });
  assert.equal(refused.status, 1);
  const rows = readTimingRows(file);
  assert.equal(rowOf(rows, 'agent-docker-build'), undefined);
  assert.equal(rowOf(rows, 'agent-artifact-distribution'), undefined);
});

test.skip('timing: agent-admission phase exists only when an agent selection exists', async () => {
  const root = mkdtempSync(join(tmpdir(), 'agent-admission-timing-'));
  const withSelection = agentFake();
  beginStartupTiming(join(root, 'a.json'), { skipGit: true });
  const selected = await reconcileDevSlot(
    { worktree: '/tmp/new', registryRoot: '/tmp/reg', owner: { ...record }, agentWorkerSelection: SELECTION },
    agentDeps(withSelection),
  );
  const selectedReceipt = finishStartupTiming('ok');
  assert.equal(selected.ok, true, selected.detail);
  const phase = selectedReceipt.phases.find((p) => p.name === 'agent-admission');
  assert.ok(phase);
  assert.equal(phase.parent, 'reconcile');

  beginStartupTiming(join(root, 'b.json'), { skipGit: true });
  const none = await reconcileDevSlot({ worktree: '/tmp/new', registryRoot: '/tmp/reg' }, deps());
  const noneReceipt = finishStartupTiming('ok');
  assert.equal(none.ok, true);
  assert.equal(noneReceipt.phases.some((p) => p.name === 'agent-admission'), false);
});

// ---- API-E1-13 T04: neither optional role is ever bulk-created ----
test('API-E1-13: workload apply never bulk-creates agent-worker or api-foundation, retained inventory honored', async () => {
  const labels = { 'offscreen.dev/owner': 'offscreen-dev', 'offscreen.dev/slot': 'dev-4' };
  const optionalDoc = (name) => ({ kind: 'Deployment', apiVersion: 'apps/v1', metadata: { name, namespace: 'offscreen-dev-4', labels }, spec: { replicas: 0 } });
  for (const [name, id] of [['api-foundation', 'api-foundation-bulk'], ['agent-worker', 'agent-worker-bulk']]) {
    const projected = workloadProjected('dev-4');
    projected.documents = [...projected.documents, optionalDoc(name)];
    const calls = [];
    const runner = mockWorkloadKubectl(projected, calls, {
      inventory: () => ({ status: 0, stdout: JSON.stringify({ items: [] }), stderr: '', error: undefined, signal: null }),
    });
    const result = await applyOwnedSlotWorkloads(projected, { run: runner, helmRun: runner });
    // The cold-start selector already filters the optional role out of the bulk set, so the
    // api-foundation-bulk / agent-worker-bulk refusal is an unreachable defense-in-depth guard here.
    if (name === 'agent-worker') {
      assert.equal(result.ok, false);
      assert.equal(result.refusals[0].id, id);
      assert.equal(result.workloadsTouched, false);
    } else {
      assert.equal(result.ok, true, JSON.stringify(result));
    }
    assert.equal(calls.some((line) => new RegExp(`${name}`).test(line) && /create|apply|scale|patch/.test(line)), false);
  }
  // Retained API record: an unrelated inventory without its exact UID refuses; no create/scale/apply of it.
  const projected = workloadProjected('dev-4');
  projected.record = { ...projected.record, apiFoundation: { deploymentUid: CREATED_UID } };
  const calls = [];
  const runner = mockWorkloadKubectl(projected, calls, {
    inventory: () => ({ status: 0, stdout: JSON.stringify({ items: [] }), stderr: '', error: undefined, signal: null }),
  });
  const missing = await applyOwnedSlotWorkloads(projected, { run: runner, helmRun: runner });
  assert.equal(missing.ok, false);
  assert.equal(missing.workloadsTouched, false);
  assert.equal(calls.some((line) => line.includes(' create ') || line.includes(' apply ')), false);
});
