import {
  mkdtempSync,
  mkdirSync,
  writeFileSync,
  chmodSync,
  readFileSync,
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

function installSlotImageFakes(root, { cachedFingerprint = null } = {}) {
  const bin = join(root, 'bin');
  mkdirSync(bin);
  const mark = join(root, 'fingerprint.mark');
  const counter = join(root, 'build.count');
  const canonicalRef = join(root, 'canonical.ref');
  if (cachedFingerprint) {
    writeFileSync(mark, cachedFingerprint);
    writeFileSync(
      canonicalRef,
      `offscreen-dev-workspace:union-${cachedFingerprint.slice(0, 16)}`,
    );
  }
  writeFileSync(
    join(bin, 'node'),
    `#!/bin/bash
if [[ "\${1:-}" == *kind-image-loader.mjs ]]; then
  if [[ "\$2" == "inspect" ]]; then
    echo '{"configId":"sha256:aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa","manifestDigest":"sha256:bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb","targetDigest":"sha256:cccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccc"}'
    exit 0
  fi
  if [[ "$IMG_MODE" == "control-fail" ]]; then echo "control load failed" >&2; exit 8; fi
  if [[ "$IMG_MODE" == "worker-fail" ]]; then echo "worker load failed" >&2; exit 9; fi
  ref="\$3"
  echo "{\\"ref\\":\\"\$ref\\",\\"digest\\":\\"sha256:aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa\\",\\"loadedNodes\\":[],\\"reusedNodes\\":[\\"cp\\",\\"worker\\"]}"
  exit 0
fi
exec "\${OFFSCREEN_REAL_NODE}" "$@"
`,
  );
  writeFileSync(
    join(bin, 'docker'),
    `#!/bin/bash
if [[ "$1" == "image" && "$2" == "inspect" ]]; then
  ref=""
  for arg in "$@"; do
    if [[ "\$arg" == offscreen-dev-workspace:* ]]; then ref="\$arg"; fi
  done
  if [[ "$*" == *offscreen.fingerprint* ]]; then
    if [[ "$IMG_MODE" == "build-fail" ]]; then
      exit 0
    fi
    if [[ -f "${mark}" && "\$ref" == offscreen-dev-workspace:union-* && "\$ref" != offscreen-dev-workspace:union-build-* ]]; then
      cat "${mark}"
    fi
    exit 0
  fi
  echo sha256:aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa
  exit 0
fi
if [[ "$1" == "build" ]]; then
  if [[ "$IMG_MODE" == "build-fail" ]]; then echo "build exploded password=hidden-secret" >&2; exit 7; fi
  echo 1 >> "${counter}"
  label=""
  tag=""
  args=("$@")
  i=0
  while [[ $i -lt \${#args[@]} ]]; do
    case "\${args[$i]}" in
      --label)
        i=$((i + 1))
        label="\${args[$i]}"
        ;;
      -t)
        i=$((i + 1))
        tag="\${args[$i]}"
        ;;
    esac
    i=$((i + 1))
  done
  if [[ "\$label" == offscreen.fingerprint=* ]]; then
    printf '%s' "\${label#offscreen.fingerprint=}" > "${mark}"
  fi
  if [[ "\$tag" == offscreen-dev-workspace:union-build-* ]]; then
    printf '%s' "\$tag" > "${canonicalRef}"
  fi
  exit 0
fi
if [[ "$1" == "tag" ]]; then
  printf '%s' "$4" > "${canonicalRef}"
  exit 0
fi
if [[ "$1" == "rmi" ]]; then exit 0; fi
if [[ "$1" == "exec" && "$*" == *"images ls"* ]]; then
  for r in \\
    offscreen-dev-workspace:dev-3-authority \\
    offscreen-dev-workspace:dev-3-web \\
    offscreen-dev-workspace:dev-3-api \\
    offscreen-dev-workspace:dev-3-worker \\
    offscreen-dev-workspace:dev-4-web; do
    printf 'docker.io/library/%s application/vnd.oci.image.index.v1+json sha256:cccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccc\\n' "$r"
  done
  if [[ -f "${canonicalRef}" ]]; then
    canon="\$(cat "${canonicalRef}")"
    printf 'docker.io/library/%s application/vnd.oci.image.index.v1+json sha256:aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa\\n' "\$canon"
  fi
  exit 0
fi
exit 0
`,
  );
  writeFileSync(join(bin, 'kind'), '#!/bin/bash\nexit 0\n');
  chmodSync(join(bin, 'node'), 0o755);
  chmodSync(join(bin, 'docker'), 0o755);
  chmodSync(join(bin, 'kind'), 0o755);
  return { bin, counter, mark };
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
  mkdirSync(join(root, 'packages/db/dist/src'), { recursive: true });
  const calls = [];
  const result = await prepareMigrationArtifact(
    { worktree: root, registryRoot },
    { slotId: 'dev-1' },
    {
      spawnSync: (cmd, args, opts) => {
        calls.push({ cmd, args, opts });
        writeFileSync(
          join(root, 'packages/db/dist/src/migrate.js'),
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
  mkdirSync(join(root, 'packages/db/dist/src'), { recursive: true });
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
    'packages/db build failed before tenant mutation',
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
  const root = mkdtempSync(join(tmpdir(), 'img-load-'));
  const fingerprint = verifiedDevImageFingerprint();
  const { bin } = installSlotImageFakes(root);
  const script = join(
    repoRoot,
    'infra/images/development/load-dev-slot-image.sh',
  );
  const run = (mode) =>
    spawnSync('bash', [script, 'dev-3', 'authority'], {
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
      detail: 'packages/db build failed before tenant mutation',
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
    { worktree: '/tmp/new', registryRoot: '/tmp/reg', owner: extra.owner ?? { ...record }, agentWorkerSelection: extra.selection === undefined ? SELECTION : extra.selection },
    used,
  );

test('default start without selection or record never touches the optional path', async () => {
  const fake = agentFake();
  const used = deps({ agentStartup: fake.agent });
  const result = await reconcileDevSlot({ worktree: '/tmp/new', registryRoot: '/tmp/reg' }, used);
  assert.equal(result.ok, true);
  assert.equal('agentWorker' in result, false);
  assert.deepEqual(fake.log, []);
});

test('first opt-in: ordered mutation log, one create at zero, acknowledgment before handoff', async () => {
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

test('initial strict observation failure stops before project, image, journal, build and create', async () => {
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

test('observer reporting a different tuple than requested is refused', async () => {
  const fake = agentFake({ observe: () => ({ ok: true, namespace: 'offscreen-dev-3', id: '11111111-2222-4333-8444-555555555555' }) });
  const result = await run(agentDeps(fake));
  assert.equal(result.ok, false);
  assert.deepEqual(fake.log, ['observe-ns']);
});

test('refreshed admission failure after build retains prepare-pending and never creates', async () => {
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

test('foreign same-name resource and unreadable inventory cause zero optional writes', async () => {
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

test('capacity refusal precedes journal and build; a post-journal race rolls back provably', async () => {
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

test('create timeout, failure and malformed results retain create-pending without retry or ack', async () => {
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

test('missing or replaced UID on readback after create retains pending', async () => {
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

test('failed acknowledgment persistence stops with create-pending retained and no activation', async () => {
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

test('Temporal namespace ID drift and namespace UID drift refuse retained custody', async () => {
  const drift = agentFake({ retained: { ...parkedRecord(), temporalNamespaceId: '11111111-2222-4333-8444-555555555555' } });
  const driftResult = await run(agentDeps(drift), { owner: { ...record, agentWorker: drift.store.record } });
  assert.match(driftResult.detail, /agent-namespace-drift/);
  assert.deepEqual(drift.log, []);
  const uid = agentFake({ retained: { ...parkedRecord(), namespaceUid: '11111111-2222-4333-8444-555555555555' }, optional: { deployment: agentDeployment(), pods: [] } });
  const uidResult = await run(agentDeps(uid, { ensureTemporal: async () => ({ ok: true, namespace: 'offscreen-dev-3', id: TEMPORAL_ID }) }), { owner: { ...record, agentWorker: uid.store.record } });
  assert.match(uidResult.detail, /agent-namespace-uid/);
  assert.equal(uid.log.some((l) => l.startsWith('journal') || l === 'build' || l === 'create'), false);
});

test('parked reactivation reuses the exact UID and frozen binding with no create', async () => {
  const fake = agentFake({ retained: parkedRecord(), optional: { deployment: agentDeployment(), pods: [] } });
  const result = await run(agentDeps(fake), { owner: { ...record, agentWorker: parkedRecord() }, selection: { enabled: true, replicas: 2, memoryProfile: 'lean' } });
  assert.equal(result.ok, true, result.detail);
  assert.equal(fake.log.includes('create'), false);
  assert.deepEqual(fake.log.filter((l) => l.startsWith('journal')), ['journal:prepare-pending', 'journal:activation-pending']);
  assert.equal(result.agentWorker.deploymentUid, CREATED_UID);
  assert.equal(result.agentWorker.record.desiredReplicas, 2);
  assert.equal(result.agentWorker.record.createAttemptId, ATTEMPT_ID);
});

test('parked reactivation refuses missing, replaced, scaled, podded and changed-artifact state', async () => {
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
  const profile = agentFake({ retained: parkedRecord() });
  assert.match((await run(agentDeps(profile), { owner, selection: { enabled: true, replicas: 1, memoryProfile: 'fallback' } })).detail, /agent-worker-profile/);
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

test('invalid selection or missing dependencies fail closed', async () => {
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
