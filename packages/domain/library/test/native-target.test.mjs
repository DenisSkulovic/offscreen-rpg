/**
 * Offline guards for the native target/runner (LIB-E1-12 T01). Nothing here connects to PostgreSQL,
 * Docker, Kubernetes or a network. Fake dependency objects only prove refusal ORDER and exact
 * identity comparison; they are never a native preflight receipt.
 */
import assert from 'node:assert/strict';
import {
  chmodSync, existsSync, mkdtempSync, readdirSync, realpathSync, statSync, symlinkSync, writeFileSync,
} from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';
import * as T from '../test-dist/fixtures/native-target.js';
import * as R from './native-runner.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const RUNNER = path.resolve(__dirname, 'native-runner.mjs');
const JOURNEY = path.resolve(__dirname, '../test-dist/fixtures/native-journey.js');

const NONCE = '0123456789abcdef';
const SHA = 'a'.repeat(40);
const SCOPE_A = '11111111-1111-4111-8111-111111111111';
const SCOPE_B = '22222222-2222-4222-8222-222222222222';
const U = (n) => `${String(n).repeat(8)}-${String(n).repeat(4)}-4${String(n).repeat(3)}-8${String(n).repeat(3)}-${String(n).repeat(12)}`;
const CID = 'c'.repeat(64);
const tmp = (p) => realpathSync(mkdtempSync(path.join(os.tmpdir(), p)));

function makeManifest(over = {}, repoRoot = '/tmp/lib-native-repo', credentialsFile = '/tmp/unused-creds.json') {
  const body = {
    format: T.NATIVE_MANIFEST_FORMAT,
    sourceSha: SHA,
    nonce: NONCE,
    authorizationId: 'auth-1',
    repoRoot,
    postgres: {
      containerId: CID, imageId: `sha256:${'d'.repeat(64)}`, host: '127.0.0.1', port: 55432,
      dbName: `offscreen_lib_${NONCE}`, role: `offscreen_lib_${NONCE}`,
      systemIdentifier: '7000000000000000001', databaseOid: '16384',
      dataDir: '/var/lib/postgresql/data/pgdata', mountSource: '/mnt/pg', mountDestination: '/var/lib/postgresql/data',
    },
    storage: {
      context: 'kind-test', clusterUid: U(3), namespace: `offscreen-lib-${NONCE}`, namespaceUid: U(4),
      deploymentName: 'seaweed', deploymentUid: U(5), containerName: 'seaweed',
      imageId: `registry.local/seaweed@sha256:${'e'.repeat(64)}`, serviceName: 'seaweed', serviceUid: U(6),
      podUid: U(7), replicaSetUid: U(8), servicePort: 8333, localPort: 19000,
      retainedVolumes: [{ pvcName: 'data', pvcUid: U(9), pvName: 'pv-data', pvUid: U(1) }],
      deploymentId: U(2),
      scopes: [{ scopeId: SCOPE_A, bucket: `lib-${NONCE}-00`, region: 'us-east-1', endpoint: 'http://127.0.0.1:19000', namespaceDigest: 'c'.repeat(64) }],
    },
    credentialsFile,
    resource: { postgresMemoryBytes: 2 * 1024 ** 3, postgresDiskBytes: 8 * 1024 ** 3, storageMemoryBytes: 768 * 1024 ** 2, storageDiskBytes: 2 * 1024 ** 3 },
    permissions: { preflight: true, migrate: true, run: true, restart: true },
    ...over,
  };
  return { ...body, manifestDigest: T.computeManifestDigest(body) };
}

function redigest(m) {
  const { manifestDigest, ...rest } = m;
  void manifestDigest;
  return { ...rest, manifestDigest: T.computeManifestDigest(rest) };
}

const clone = (x) => JSON.parse(JSON.stringify(x));
const CREDS = { postgresPassword: 'pw', storage: [{ scopeId: SCOPE_A, accessKeyId: 'ak', secretAccessKey: 'sk' }] };

function writeFixture(mutate = (m) => m, creds = CREDS, mode = 0o600) {
  const dir = tmp('lib-native-');
  const credsPath = path.join(dir, 'creds.json');
  writeFileSync(credsPath, JSON.stringify(creds), { mode });
  chmodSync(credsPath, mode);
  const manifest = redigest(mutate(makeManifest({}, dir, credsPath)));
  const manifestPath = path.join(dir, 'manifest.json');
  writeFileSync(manifestPath, JSON.stringify(manifest));
  return { dir, manifestPath, credsPath, manifest };
}

const refusal = (code) => (err) => {
  assert.ok(err instanceof T.NativeTargetError, `expected NativeTargetError, got ${err}`);
  assert.equal(err.code, code);
  return true;
};

// Synthetic docker/kubectl JSON shapes derived from the manifest. NOT a native observation.
function makeWorld(m) {
  const st = m.storage;
  const podSpec = {
    containers: [{ name: st.containerName, resources: { limits: { memory: '768Mi' } } }],
    volumes: st.retainedVolumes.map((v) => ({ persistentVolumeClaim: { claimName: v.pvcName } })),
  };
  const labels = { [T.PROOF_LABEL_KEY]: m.nonce };
  return {
    dockerInspect: [{
      Id: m.postgres.containerId, Image: m.postgres.imageId, Config: { Labels: { ...labels } }, State: { Running: true },
      HostConfig: { Memory: m.resource.postgresMemoryBytes },
      NetworkSettings: { Ports: { '5432/tcp': [{ HostIp: '127.0.0.1', HostPort: String(m.postgres.port) }] } },
      Mounts: [{ Source: m.postgres.mountSource, Destination: m.postgres.mountDestination }],
    }],
    df: 'Filesystem 1-blocks Used Available Capacity Mounted on\n/dev/x 100 1 9999999999999 1% /data\n',
    pg: [m.postgres.dbName, m.postgres.role, '180007', 'UTF8', m.postgres.dataDir, m.postgres.systemIdentifier, m.postgres.databaseOid],
    kubeSystem: { metadata: { name: 'kube-system', uid: st.clusterUid } },
    namespace: { metadata: { name: st.namespace, uid: st.namespaceUid, labels: { ...labels } } },
    deployment: {
      metadata: { name: st.deploymentName, uid: st.deploymentUid, namespace: st.namespace, labels: { ...labels }, resourceVersion: '42' },
      spec: { template: { metadata: { labels: { app: 'seaweed' }, annotations: { keep: 'me' } }, spec: podSpec } },
    },
    service: {
      metadata: { name: st.serviceName, uid: st.serviceUid, namespace: st.namespace, labels: { ...labels } },
      spec: { selector: { app: 'seaweed' }, ports: [{ port: st.servicePort }] },
    },
    pods: {
      items: [{
        metadata: { uid: st.podUid, namespace: st.namespace, ownerReferences: [{ controller: true, kind: 'ReplicaSet', uid: st.replicaSetUid, name: 'seaweed-rs' }] },
        status: { phase: 'Running', conditions: [{ type: 'Ready', status: 'True' }], containerStatuses: [{ name: st.containerName, imageID: st.imageId, ready: true }] },
        spec: podSpec,
      }],
    },
    replicaSet: { metadata: { name: 'seaweed-rs', uid: st.replicaSetUid, namespace: st.namespace, ownerReferences: [{ controller: true, kind: 'Deployment', uid: st.deploymentUid }] } },
    pvc: Object.fromEntries(st.retainedVolumes.map((v) => [v.pvcName, {
      metadata: { name: v.pvcName, uid: v.pvcUid, namespace: st.namespace, labels: { ...labels } },
      spec: { volumeName: v.pvName, resources: { requests: { storage: '2Gi' } } }, status: { phase: 'Bound' },
    }])),
    pv: Object.fromEntries(st.retainedVolumes.map((v) => [v.pvName, {
      metadata: { name: v.pvName, uid: v.pvUid },
      spec: { claimRef: { namespace: st.namespace, name: v.pvcName, uid: v.pvcUid } }, status: { phase: 'Bound' },
    }])),
    head: m.sourceSha, dirty: '',
  };
}

function fakeDeps(world, repoRoot) {
  const calls = [];
  const ok = (stdout) => ({ status: 0, stdout, stderr: '' });
  const bad = { status: 1, stdout: '', stderr: 'unexpected' };
  const exec = (command, argv) => {
    calls.push([command, ...argv].join(' '));
    if (command === 'git') {
      if (argv.includes('--show-toplevel')) return ok(`${repoRoot}\n`);
      if (argv.includes('HEAD')) return ok(`${world.head}\n`);
      if (argv.includes('status')) return ok(world.dirty);
      return bad;
    }
    if (command === 'docker') {
      return argv[0] === 'inspect' ? ok(JSON.stringify(world.dockerInspect)) : argv[0] === 'exec' ? ok(world.df) : bad;
    }
    const get = argv.indexOf('get');
    const what = argv[get + 1];
    if (what === 'namespace') return ok(JSON.stringify(argv[get + 2] === 'kube-system' ? world.kubeSystem : world.namespace));
    if (what === 'pods') return ok(JSON.stringify(world.pods));
    const [kind, name] = what.split('/');
    const doc = { deployment: world.deployment, service: world.service, replicaset: world.replicaSet, pvc: world.pvc[name], pv: world.pv[name] }[kind];
    return doc ? ok(JSON.stringify(doc)) : bad;
  };
  const pgCalls = [];
  return { calls, pgCalls, deps: { exec, pgIdentity: async (url) => { pgCalls.push(url); return world.pg; } } };
}

function authorizedFixture(mutate) {
  const f = writeFixture(mutate);
  const target = T.authorizeTarget(T.readManifestFile(f.manifestPath), 'preflight');
  return { ...f, target };
}

describe('native-target static guards (local files only)', () => {
  it('pins deadlines and resource caps to the contract', () => {
    assert.equal(T.NATIVE_DEADLINES.runMs, 45 * 60_000);
    assert.equal(T.NATIVE_DEADLINES.barrierMs, 15_000);
    assert.deepEqual(T.NATIVE_DEADLINES.sqlPolicy, { policyMs: 5000, statementMs: 2000, lockMs: 1000 });
    assert.deepEqual(T.NATIVE_DEADLINES.storageHandler, { connectionTimeout: 2000, requestTimeout: 5000, socketTimeout: 5000 });
    assert.equal(R.RUN_DEADLINE_MS_EXPORT, T.NATIVE_DEADLINES.runMs);
    assert.equal(R.BARRIER_DEADLINE_MS_EXPORT, T.NATIVE_DEADLINES.barrierMs);
  });

  it('digest follows the section 5.1 array and is order-independent for volumes and scopes', () => {
    const m = makeManifest();
    const { manifestDigest, ...rest } = m;
    assert.equal(manifestDigest, T.computeManifestDigest(rest));
    const two = { ...rest, storage: { ...rest.storage, scopes: [
      rest.storage.scopes[0], { ...rest.storage.scopes[0], scopeId: SCOPE_B, bucket: `lib-${NONCE}-01` }] } };
    const swapped = { ...two, storage: { ...two.storage, scopes: [...two.storage.scopes].reverse() } };
    assert.equal(T.computeManifestDigest(two), T.computeManifestDigest(swapped));
    assert.equal(T.canonicalDigestArray(rest)[0], T.NATIVE_MANIFEST_FORMAT);
    assert.equal(T.canonicalDigestArray(rest).length, 10);
    assert.notEqual(T.computeManifestDigest({ ...rest, nonce: 'f'.repeat(16) }), manifestDigest);
  });

  it('parse rejects unknown, missing and malformed fields', () => {
    const m = makeManifest();
    assert.throws(() => T.parseManifestJson(JSON.stringify({ ...m, extra: 1 })), refusal('unknown-field'));
    const { nonce, ...noNonce } = m;
    void nonce;
    assert.throws(() => T.parseManifestJson(JSON.stringify(noNonce)), refusal('missing-field'));
    const cases = [
      [(x) => { x.sourceSha = 'a'.repeat(64); }, 'invalid-source-sha'],
      [(x) => { x.postgres.containerId = 'abc123'; }, 'invalid-field'],
      [(x) => { x.postgres.imageId = 'latest'; }, 'invalid-field'],
      [(x) => { x.postgres.databaseOid = '016384'; }, 'invalid-field'],
      [(x) => { x.postgres.dataDir = 'relative/dir'; }, 'unsafe-path'],
      [(x) => { x.postgres.mountSource = '/mnt/../etc'; }, 'unsafe-path'],
      [(x) => { x.storage.imageId = 'registry/seaweed:latest'; }, 'invalid-field'],
      [(x) => { x.resource.postgresMemoryBytes = 3 * 1024 ** 3; }, 'invalid-resource'],
      [(x) => { x.resource.postgresDiskBytes = 1; }, 'invalid-resource'],
      [(x) => { x.resource.storageMemoryBytes = 1024 ** 3; }, 'invalid-resource'],
      [(x) => { x.permissions.run = 'yes'; }, 'invalid-field'],
      [(x) => { x.format = 'library.native-target.v0'; }, 'unsupported-format'],
      [(x) => { x.storage.scopes.push({ ...x.storage.scopes[0] }); }, 'duplicate-scope'],
    ];
    for (const [mutate, code] of cases) {
      const x = clone(m);
      mutate(x);
      assert.throws(() => T.parseManifestJson(JSON.stringify(x)), refusal(code), code);
    }
    assert.throws(() => T.parseManifestJson('x'.repeat(65 * 1024)), refusal('manifest-too-large'));
    assert.throws(() => T.readManifestFile('relative.json'), refusal('manifest-path-relative'));
  });

  it('refuses mismatched, foreign and forbidden identity before any operation', () => {
    const cases = [
      [(m) => { m.postgres.host = '10.0.0.1'; }, 'non-loopback-host'],
      [(m) => { m.postgres.dbName = 'offscreen_lib_ffffffffffffffff'; }, 'nonce-db-mismatch'],
      [(m) => { m.storage.namespace = 'offscreen-lib-ffffffffffffffff'; }, 'nonce-namespace-mismatch'],
      [(m) => { m.storage.scopes[0].bucket = 'lib-other-00'; }, 'nonce-bucket-mismatch'],
      [(m) => { m.storage.scopes[0].endpoint = 'http://10.0.0.5:19000'; }, 'endpoint-mismatch'],
      [(m) => { m.storage.namespace = 'default'; }, 'forbidden-target'],
      [(m) => { m.postgres.dbName = 'postgres'; }, 'forbidden-target'],
      [(m) => { m.storage.context = 'prod-cluster'; }, 'forbidden-target'],
      [(m) => { m.postgres.port = m.storage.localPort; }, 'port-conflict'],
      [(m) => { m.postgres.dataDir = '/elsewhere/pgdata'; }, 'datadir-outside-mount'],
      [(m) => { m.permissions = { preflight: false, migrate: true, run: true, restart: true }; }, 'permission-denied'],
    ];
    for (const [mutate, code] of cases) {
      // Each manifest keeps a VALID digest, so the identity guard itself must refuse.
      const f = writeFixture((m) => { const x = clone(m); mutate(x); return x; });
      assert.throws(() => T.authorizeTarget(T.readManifestFile(f.manifestPath), 'preflight'), refusal(code), code);
    }
    const f = writeFixture();
    const raw = T.readManifestFile(f.manifestPath);
    assert.throws(() => T.authorizeTarget({ ...raw, manifestDigest: 'b'.repeat(64) }, 'preflight'), refusal('digest-mismatch'));
  });

  it('refuses credential file defects before use', () => {
    const open = (f) => () => T.authorizeTarget(T.readManifestFile(f.manifestPath), 'preflight');
    assert.throws(open(writeFixture((m) => m, CREDS, 0o644)), refusal('credentials-mode'));
    assert.throws(open(writeFixture((m) => m, { postgresPassword: 'p', storage: [] })), refusal('credentials-scope-count'));
    assert.throws(open(writeFixture((m) => m, { postgresPassword: 'p', storage: [{ scopeId: SCOPE_B, accessKeyId: 'a', secretAccessKey: 's' }] })), refusal('credentials-scope-missing'));
    assert.throws(open(writeFixture((m) => m, { postgresPassword: 'p', extra: 1, storage: CREDS.storage })), refusal('unknown-field'));
    const f = writeFixture();
    const link = path.join(f.dir, 'link.json');
    symlinkSync(f.credsPath, link);
    assert.throws(() => T.readCredentialsFile(link), refusal('credentials-symlink'));
    assert.throws(() => T.readCredentialsFile(path.join(f.dir, 'nope.json')), refusal('credentials-missing'));
    assert.throws(() => T.readCredentialsFile('rel/creds.json'), refusal('credentials-path-escape'));
    assert.throws(() => T.readCredentialsFile(`${f.dir}/../x.json`), refusal('credentials-path-escape'));
    assert.ok(T.authorizeTarget(T.readManifestFile(f.manifestPath), 'preflight'));
  });

  it('phase permission matrix', () => {
    const all = { preflight: true, migrate: true, run: true, restart: true };
    assert.doesNotThrow(() => T.assertPhasePermissions('run', all));
    for (const k of ['preflight', 'migrate', 'run', 'restart']) {
      assert.throws(() => T.assertPhasePermissions('run', { ...all, [k]: false }), refusal('permission-denied'), k);
    }
    assert.throws(() => T.assertPhasePermissions('preflight', { ...all, preflight: false }), refusal('permission-denied'));
    assert.throws(() => T.assertPhasePermissions('resume', all, { hasJournal: false }), refusal('resume-without-journal'));
    assert.throws(() => T.assertPhasePermissions('resume', { ...all, restart: false }, { hasJournal: true, pendingRestart: true }), refusal('resume-restart-held'));
    assert.doesNotThrow(() => T.assertPhasePermissions('resume', { ...all, migrate: false, restart: false }, { hasJournal: true }));
    assert.throws(() => T.assertPhasePermissions('cleanup', all), refusal('invalid-phase'));
  });

  it('builds argv arrays, explicit URL and explicit DB env without ambient discovery', () => {
    assert.deepEqual(T.buildDockerInspectArgv('x'), ['inspect', 'x']);
    assert.deepEqual(T.buildDockerExecDfArgv('x', '/d'), ['exec', 'x', 'df', '-PB1', '/d']);
    assert.deepEqual(T.buildKubectlPortForwardArgv('c', 'n', 's', 19000, 8333),
      ['--context', 'c', '-n', 'n', 'port-forward', 'service/s', '19000:8333', '--address', '127.0.0.1']);
    assert.ok(T.buildKubectlGetPodsBySelectorArgv('c', 'n', { b: '2', a: '1' }).includes('a=1,b=2'));
    assert.deepEqual(T.buildKubectlRolloutStatusArgv('c', 'n', 'd'),
      ['--context', 'c', '-n', 'n', 'rollout', 'status', 'deployment/d', '--timeout=120s']);
    const m = makeManifest();
    assert.equal(T.buildPostgresDatabaseUrl(m, 'p@ss/w:rd'), `postgresql://offscreen_lib_${NONCE}:p%40ss%2Fw%3Ard@127.0.0.1:55432/offscreen_lib_${NONCE}`);
    assert.throws(() => T.buildPostgresDatabaseUrl({ ...m, postgres: { ...m.postgres, host: 'db.example' } }, 'p'), refusal('non-loopback-host'));
    process.env.DATABASE_URL = 'postgresql://ambient/should-not-be-used';
    try {
      const env = T.buildNativeDatabaseEnv('postgresql://u:p@127.0.0.1:1/d', 'runtime');
      assert.equal(env.DATABASE_URL, 'postgresql://u:p@127.0.0.1:1/d');
      assert.equal(env.DB_STATEMENT_TIMEOUT_MS, '2000');
      assert.equal(env.DB_POOL_MAX, '4');
      assert.equal(T.buildNativeDatabaseEnv('u', 'migration').DB_STATEMENT_TIMEOUT_MS, '60000');
    } finally {
      delete process.env.DATABASE_URL;
    }
    assert.equal(T.buildPostgresReadOnlyIdentityQuery().startsWith('BEGIN READ ONLY;'), true);
  });
});

describe('native preflight order and exact identity (fake deps: refusal logic only)', () => {
  it('runs every verification in order and returns a bounded receipt when everything matches', async () => {
    const f = authorizedFixture();
    const { deps, calls, pgCalls } = fakeDeps(makeWorld(f.manifest), f.dir);
    const receipt = await T.runNativePreflight(f.target, deps);
    assert.deepEqual(receipt.steps, ['repo', 'docker-inspect', 'docker-df', 'postgres-identity', 'kube-cluster',
      'kube-namespace', 'kube-deployment', 'kube-service', 'kube-pod', 'kube-replicaset', 'kube-volumes']);
    assert.equal(receipt.manifestDigest, f.manifest.manifestDigest);
    assert.equal(pgCalls.length, 1);
    assert.ok(calls.every((c) => !/delete|create|apply|patch|rollout|port-forward|\brm\b/.test(c)), 'read-only argv only');
    assert.ok(pgCalls[0].startsWith('postgresql://'), 'explicit URL');
  });

  it('refuses an unbranded target before any exec or connection', async () => {
    const f = authorizedFixture();
    const { deps, calls, pgCalls } = fakeDeps(makeWorld(f.manifest), f.dir);
    const forged = { manifest: f.target.manifest, credentials: f.target.credentials, phase: 'preflight' };
    await assert.rejects(() => T.runNativePreflight(forged, deps), refusal('not-authorized'));
    await assert.rejects(() => T.runNativePreflight({ ...f.target }, deps), refusal('not-authorized'));
    assert.equal(calls.length, 0);
    assert.equal(pgCalls.length, 0);
  });

  const docker = [
    ['container id', (w) => { w.dockerInspect[0].Id = 'f'.repeat(64); }],
    ['image', (w) => { w.dockerInspect[0].Image = `sha256:${'0'.repeat(64)}`; }],
    ['ownership label absent', (w) => { w.dockerInspect[0].Config.Labels = {}; }],
    ['ownership label foreign nonce', (w) => { w.dockerInspect[0].Config.Labels[T.PROOF_LABEL_KEY] = 'f'.repeat(16); }],
    ['not running', (w) => { w.dockerInspect[0].State.Running = false; }],
    ['memory', (w) => { w.dockerInspect[0].HostConfig.Memory = 0; }],
    ['non-loopback binding', (w) => { w.dockerInspect[0].NetworkSettings.Ports['5432/tcp'][0].HostIp = '0.0.0.0'; }],
    ['port', (w) => { w.dockerInspect[0].NetworkSettings.Ports['5432/tcp'][0].HostPort = '1'; }],
    ['mount', (w) => { w.dockerInspect[0].Mounts[0].Source = '/mnt/other'; }],
    ['two containers', (w) => { w.dockerInspect.push(w.dockerInspect[0]); }],
  ];
  for (const [name, mutate] of docker) {
    it(`docker ${name} refuses before any PostgreSQL connection or Kubernetes read`, async () => {
      const f = authorizedFixture();
      const world = makeWorld(f.manifest);
      mutate(world);
      const { deps, calls, pgCalls } = fakeDeps(world, f.dir);
      await assert.rejects(() => T.runNativePreflight(f.target, deps), refusal('identity-mismatch'));
      assert.equal(pgCalls.length, 0);
      assert.ok(!calls.some((c) => c.startsWith('kubectl')));
    });
  }

  it('insufficient free disk refuses before PostgreSQL', async () => {
    const f = authorizedFixture();
    const world = makeWorld(f.manifest);
    world.df = 'Filesystem 1-blocks Used Available Capacity Mounted on\n/dev/x 100 1 1000 1% /data\n';
    const { deps, pgCalls } = fakeDeps(world, f.dir);
    await assert.rejects(() => T.runNativePreflight(f.target, deps), refusal('resource-unavailable'));
    assert.equal(pgCalls.length, 0);
  });

  it('repository HEAD mismatch or dirty proof paths refuse before docker', async () => {
    for (const [key, value, code] of [['head', 'b'.repeat(40), 'repo-mismatch'], ['dirty', ' M packages/foundation/db/x.ts\n', 'repo-dirty']]) {
      const f = authorizedFixture();
      const world = makeWorld(f.manifest);
      world[key] = value;
      const { deps, calls, pgCalls } = fakeDeps(world, f.dir);
      await assert.rejects(() => T.runNativePreflight(f.target, deps), refusal(code));
      assert.ok(!calls.some((c) => c.startsWith('docker') || c.startsWith('kubectl')));
      assert.equal(pgCalls.length, 0);
    }
  });

  for (let i = 0; i < 7; i += 1) {
    it(`postgres identity field ${i} mismatch refuses before Kubernetes and migration`, async () => {
      const f = authorizedFixture();
      const world = makeWorld(f.manifest);
      world.pg = world.pg.map((v, j) => (j === i ? `${v}x` : v));
      const { deps, calls } = fakeDeps(world, f.dir);
      await assert.rejects(() => T.runNativePreflight(f.target, deps), refusal('identity-mismatch'));
      assert.ok(!calls.some((c) => c.startsWith('kubectl')));
    });
  }

  it('postgres connection failure is a refusal with no credential leak', async () => {
    const f = authorizedFixture();
    const { deps } = fakeDeps(makeWorld(f.manifest), f.dir);
    const failing = { ...deps, pgIdentity: async () => { throw new Error('password=pw refused'); } };
    await assert.rejects(() => T.runNativePreflight(f.target, failing), (e) => {
      assert.equal(e.code, 'pg-identity-failed');
      assert.ok(!/pw/.test(e.message));
      return true;
    });
  });

  // [name, mutation, exact number of kubectl reads made up to and including the refusing one]
  const kube = [
    ['foreign cluster uid', (w) => { w.kubeSystem.metadata.uid = U(0); }, 1],
    ['foreign namespace uid', (w) => { w.namespace.metadata.uid = U(0); }, 2],
    ['namespace ownership label absent', (w) => { w.namespace.metadata.labels = {}; }, 2],
    ['deployment uid', (w) => { w.deployment.metadata.uid = U(0); }, 3],
    ['deployment memory limit', (w) => { w.deployment.spec.template.spec.containers[0].resources.limits.memory = '1Gi'; }, 3],
    ['deployment volume claim', (w) => { w.deployment.spec.template.spec.volumes[0].persistentVolumeClaim.claimName = 'other'; }, 3],
    ['service selector', (w) => { w.service.spec.selector = { app: 'someone-else' }; }, 4],
    ['service port', (w) => { w.service.spec.ports = [{ port: 1 }]; }, 4],
    ['two selected pods', (w) => { w.pods.items.push(w.pods.items[0]); }, 5],
    ['pod uid', (w) => { w.pods.items[0].metadata.uid = U(0); }, 5],
    ['pod image id', (w) => { w.pods.items[0].status.containerStatuses[0].imageID = `x@sha256:${'0'.repeat(64)}`; }, 5],
    ['pod not ready', (w) => { w.pods.items[0].status.conditions[0].status = 'False'; }, 5],
    ['replicaset owner', (w) => { w.replicaSet.metadata.ownerReferences[0].uid = U(0); }, 6],
    ['pvc uid', (w) => { w.pvc.data.metadata.uid = U(0); }, 8],
    ['pvc unbound', (w) => { w.pvc.data.status.phase = 'Pending'; }, 8],
    ['pv claimRef uid', (w) => { w.pv['pv-data'].spec.claimRef.uid = U(0); }, 8],
    ['pv claimRef namespace', (w) => { w.pv['pv-data'].spec.claimRef.namespace = 'elsewhere'; }, 8],
    ['pv uid', (w) => { w.pv['pv-data'].metadata.uid = U(0); }, 8],
  ];
  for (const [name, mutate, reads] of kube) {
    it(`kubernetes ${name} refuses and no later object is read`, async () => {
      const f = authorizedFixture();
      const world = makeWorld(f.manifest);
      mutate(world);
      const { deps, calls } = fakeDeps(world, f.dir);
      await assert.rejects(() => T.runNativePreflight(f.target, deps), refusal('identity-mismatch'));
      const kubectl = calls.filter((c) => c.startsWith('kubectl'));
      assert.equal(kubectl.length, reads);
      assert.ok(kubectl.every((c) => c.startsWith('kubectl --context kind-test')), 'always an explicit context');
    });
  }

  it('restart verification requires a new pod and unchanged immutable identity', () => {
    const m = makeManifest();
    const w = makeWorld(m);
    assert.throws(() => T.verifyKubePods(m, w.pods, { mode: 'restarted', previousPodUid: m.storage.podUid }), refusal('identity-mismatch'));
    const next = clone(w.pods);
    next.items[0].metadata.uid = U(0);
    next.items[0].metadata.ownerReferences[0].uid = U(0);
    assert.equal(T.verifyKubePods(m, next, { mode: 'restarted', previousPodUid: m.storage.podUid }).podUid, U(0));
    assert.throws(() => T.verifyKubePods(m, next, { mode: 'manifest' }), refusal('identity-mismatch'));
    const stale = clone(next);
    stale.items[0].metadata.uid = m.storage.podUid;
    assert.throws(() => T.verifyKubePods(m, stale, { mode: 'restarted', previousPodUid: U(0) }), refusal('identity-mismatch'));
    const rebound = clone(w.deployment);
    rebound.metadata.uid = U(0);
    assert.throws(() => T.verifyKubeDeployment(m, rebound), refusal('identity-mismatch'));
  });

  it('restart patch tests uid and resourceVersion, preserves annotations and touches nothing else', () => {
    const m = makeManifest();
    const w = makeWorld(m);
    const { patch, argv } = T.buildRestartPatch(m, w.deployment, 'run');
    assert.deepEqual(patch.map((p) => [p.op, p.path]), [
      ['test', '/metadata/uid'], ['test', '/metadata/resourceVersion'], ['add', '/spec/template/metadata/annotations']]);
    assert.equal(patch[0].value, m.storage.deploymentUid);
    assert.equal(patch[1].value, '42');
    assert.deepEqual(patch[2].value, { keep: 'me', 'offscreen.library-proof/restart': `${NONCE}-run` });
    assert.deepEqual(argv.slice(0, 4), ['--context', 'kind-test', '-n', m.storage.namespace]);
    assert.ok(argv.includes('--type=json'));
    const foreign = clone(w.deployment);
    foreign.metadata.uid = U(0);
    assert.throws(() => T.buildRestartPatch(m, foreign, 'run'), refusal('restart-target-mismatch'));
    const noRv = clone(w.deployment);
    delete noRv.metadata.resourceVersion;
    assert.throws(() => T.buildRestartPatch(m, noRv, 'run'), refusal('restart-target-mismatch'));
    assert.throws(() => T.buildRestartPatch(m, w.deployment, 'a b'), refusal('invalid-phase'));
  });
});

describe('migration, journal and cleanup guards', () => {
  it('migrates only the verified owned DB, through the explicit public runner, in the run phase', async () => {
    const f = writeFixture();
    const manifest = T.readManifestFile(f.manifestPath);
    const run = T.authorizeTarget(manifest, 'run');
    const applied = [];
    const world = makeWorld(manifest);
    await T.applyOwnedMigrations(run, {
      verifyIdentity: async () => world.pg,
      applyMigrations: async (env, folder) => { applied.push([env, folder]); },
    });
    assert.equal(applied.length, 1);
    assert.equal(applied[0][1], path.resolve(manifest.repoRoot, 'packages/foundation/db/migrations'));
    assert.equal(applied[0][0].DB_STATEMENT_TIMEOUT_MS, '60000');
    assert.match(applied[0][0].DATABASE_URL, /@127\.0\.0\.1:55432\//);

    const bad = [];
    await assert.rejects(() => T.applyOwnedMigrations(run, {
      verifyIdentity: async () => world.pg.map((v, i) => (i === 6 ? '1' : v)),
      applyMigrations: async () => { bad.push(1); },
    }), refusal('identity-mismatch'));
    const pre = T.authorizeTarget(manifest, 'preflight');
    await assert.rejects(() => T.applyOwnedMigrations(pre, { verifyIdentity: async () => world.pg, applyMigrations: async () => bad.push(2) }), refusal('permission-denied'));
    await assert.rejects(() => T.applyOwnedMigrations({ ...run }, { verifyIdentity: async () => world.pg, applyMigrations: async () => bad.push(3) }), refusal('not-authorized'));
    const noMigrate = T.authorizeTarget(redigest({ ...manifest, permissions: { ...manifest.permissions, migrate: false } }), 'resume', { hasJournal: true });
    await assert.rejects(() => T.applyOwnedMigrations(noMigrate, { verifyIdentity: async () => world.pg, applyMigrations: async () => bad.push(4) }), refusal('permission-denied'));
    assert.equal(bad.length, 0, 'foreign OID, wrong phase, forged brand and absent permission all refuse before migration');
  });

  it('journal is strict, bound to the original manifest, refuses unknown holders and the 17th receipt', () => {
    const m = makeManifest();
    const j = T.newJournal(m);
    assert.deepEqual(T.parseJournalJson(JSON.stringify(j)), j);
    assert.doesNotThrow(() => T.assertJournalMatchesManifest(m, j));
    assert.throws(() => T.parseJournalJson(JSON.stringify({ ...j, extra: 1 })), refusal('unknown-field'));
    assert.throws(() => T.parseJournalJson('{'), refusal('journal-malformed'));
    assert.throws(() => T.assertJournalMatchesManifest(m, { ...j, manifestDigest: 'b'.repeat(64) }), refusal('journal-mismatch'));
    assert.throws(() => T.assertJournalMatchesManifest(m, { ...j, nonce: 'f'.repeat(16) }), refusal('journal-mismatch'));
    assert.throws(() => T.assertJournalMatchesManifest(m, { ...j, holderUnknown: true }), refusal('holder-unknown'));
    assert.throws(() => T.assertJournalMatchesManifest(m, { ...j, phases: [{ phase: 'run', startedAt: 'x' }] }), refusal('holder-unknown'));
    const input = { executorId: U(1), exitReceiptId: U(2), phase: 'run', exitCode: 0, signal: null };
    let cur = j;
    for (let i = 0; i < T.MAX_EXECUTOR_RECEIPTS; i += 1) {
      cur = { ...cur, executors: [...cur.executors, T.makeExitReceipt(m, cur, input)] };
    }
    assert.throws(() => T.makeExitReceipt(m, cur, input), refusal('executor-cap'));
    assert.throws(() => T.makeExitReceipt(m, j, { ...input, executorId: 'not-a-uuid' }), refusal('invalid-uuid'));
  });

  it('journal write is atomic, private and never follows a symlink', () => {
    const dir = tmp('lib-native-j-');
    const p = path.join(dir, 'm.json.journal.json');
    T.writeJournalAtomic(p, T.newJournal(makeManifest()));
    assert.equal(statSync(p).mode & 0o777, 0o600);
    assert.deepEqual(readdirSync(dir), ['m.json.journal.json'], 'no temp left behind');
    const link = path.join(dir, 'link.journal.json');
    symlinkSync(p, link);
    assert.throws(() => T.writeJournalAtomic(link, T.newJournal(makeManifest())), refusal('journal-symlink'));
    assert.throws(() => T.writeJournalAtomic('rel.json', T.newJournal(makeManifest())), refusal('journal-path-relative'));
  });

  it('cleanup authorization is separate, exact, and never deletes', () => {
    const m = makeManifest();
    const req = {
      format: T.CLEANUP_FORMAT, cleanupAuthorizationId: 'cleanup-1', manifestDigest: m.manifestDigest, nonce: m.nonce,
      sourceSha: m.sourceSha, containerId: m.postgres.containerId, namespace: m.storage.namespace,
      namespaceUid: m.storage.namespaceUid, pvUids: m.storage.retainedVolumes.map((v) => v.pvUid),
    };
    const plan = T.validateCleanupAuthorization(m, req);
    assert.equal(plan.requiresLiveVerification, true);
    assert.equal(plan.namespaceUid, m.storage.namespaceUid);
    assert.ok(Object.isFrozen(plan));
    assert.equal(Object.keys(plan).some((k) => /argv|command|delete/i.test(k)), false);
    const bad = [
      [{ ...req, cleanupAuthorizationId: m.authorizationId }, 'cleanup-mismatch'],
      [{ ...req, containerId: 'f'.repeat(64) }, 'cleanup-mismatch'],
      [{ ...req, namespaceUid: U(0) }, 'cleanup-mismatch'],
      [{ ...req, pvUids: [U(0)] }, 'cleanup-mismatch'],
      [{ ...req, pvUids: [...req.pvUids, U(0)] }, 'cleanup-mismatch'],
      [{ ...req, manifestDigest: 'b'.repeat(64) }, 'cleanup-mismatch'],
      [{ ...req, extra: 1 }, 'unknown-field'],
      [{ ...req, format: 'x' }, 'cleanup-mismatch'],
    ];
    for (const [r, code] of bad) assert.throws(() => T.validateCleanupAuthorization(m, r), refusal(code), code);
    assert.throws(() => T.validateCleanupAuthorization(redigest({ ...m, storage: { ...m.storage, namespace: 'kube-system' } }), req), refusal('forbidden-target'));
  });
});

describe('native-runner: no side effects before guards', () => {
  it('argv parsing is strict and has no cleanup or default-target option', () => {
    assert.deepEqual(R.parseRunnerArgv(['--manifest', '/a/m.json', '--phase', 'run', '--group', 'A2']), { help: false, manifest: '/a/m.json', phase: 'run', group: 'A2' });
    assert.deepEqual(R.parseRunnerArgv(['--manifest', '/a/m.json', '--phase', 'preflight']), { help: false, manifest: '/a/m.json', phase: 'preflight' });
    assert.equal(R.parseRunnerArgv(['--help']).help, true);
    for (const argv of [
      [], ['--manifest', 'rel.json', '--phase', 'run'], ['--manifest', '/a', '--phase', 'cleanup'], ['--manifest', '/a'],
      ['--phase', 'preflight'], ['--manifest', '/a', '--phase', 'run', '--group', 'A2', '--cleanup'], ['--manifest', '/a', '--phase', 'run', '--group', 'A2', '--url', 'x'],
      ['--manifest', '/a', '--manifest', '/b', '--phase', 'run'], ['--manifest'], ['--manifest', '--phase', 'run'],
      ['--manifest', '/a', '--phase', 'run', '--session-nonce', 'n'], ['--worker', '--phase', 'run'],
    ]) {
      assert.throws(() => R.parseRunnerArgv(argv), R.RunnerUsageError, JSON.stringify(argv));
    }
  });

  it('--help and invalid arguments exit without starting a subprocess', () => {
    // PATH is emptied: an attempt to start git/docker/kubectl would surface as an error.
    const env = { PATH: '' };
    const help = spawnSync(process.execPath, [RUNNER, '--help'], { encoding: 'utf8', env });
    assert.equal(help.status, 0);
    assert.match(help.stdout, /--manifest/);
    for (const argv of [[], ['--bogus'], ['--manifest', 'rel', '--phase', 'run'], ['--manifest', '/x', '--phase', 'cleanup']]) {
      const r = spawnSync(process.execPath, [RUNNER, ...argv], { encoding: 'utf8', env });
      assert.equal(r.status, 2, JSON.stringify(argv));
      assert.match(r.stderr, /usage:/);
    }
  });

  it('importing the runner does nothing observable', () => {
    const r = spawnSync(process.execPath, ['-e', `import(${JSON.stringify(RUNNER)}).then(() => process.stdout.write('imported'))`], { encoding: 'utf8', env: { PATH: '' } });
    assert.equal(r.status, 0, r.stderr);
    assert.equal(r.stdout, 'imported');
    assert.equal(r.stderr, '');
  });

  it('refuses a direct worker without an IPC parent and session nonce', () => {
    const r = spawnSync(process.execPath, [RUNNER, '--worker', '--manifest', '/a/m.json', '--phase', 'run', '--group', 'A2', '--session-nonce', 'x'], { encoding: 'utf8' });
    assert.equal(r.status, 12);
    assert.match(r.stderr, /refuse direct worker/);
  });

  it('refuses bad manifests, foreign identity and absent permission before any preflight command', () => {
    const env = { PATH: '' };
    const cases = [
      ['digest', (() => { const f = writeFixture(); writeFileSync(f.manifestPath, JSON.stringify({ ...f.manifest, manifestDigest: 'b'.repeat(64) })); return f.manifestPath; })(), 'preflight', /digest-mismatch/],
      ['foreign namespace', writeFixture((m) => ({ ...m, storage: { ...m.storage, namespace: 'default' } })).manifestPath, 'preflight', /forbidden-target/],
      ['permission', writeFixture((m) => ({ ...m, permissions: { ...m.permissions, restart: false } })).manifestPath, 'run', /permission-denied/],
      ['resume without journal', writeFixture().manifestPath, 'resume', /resume-without-journal/],
      ['missing manifest', path.join(tmp('lib-native-none-'), 'm.json'), 'preflight', /manifest-unreadable/],
    ];
    for (const [name, manifestPath, phase, re] of cases) {
      const r = spawnSync(process.execPath, [RUNNER, '--manifest', manifestPath, '--phase', phase, ...(phase === 'preflight' ? [] : ['--group', 'journey'])], { encoding: 'utf8', env });
      assert.equal(r.status, 10, `${name}: ${r.stderr}`);
      assert.match(r.stderr, re, name);
      assert.ok(!r.stdout.includes('preflight-verified') && !r.stdout.includes('exit'), name);
    }
  });
});

describe('native-runner process supervision (local node children only)', () => {
  it('deadline overrun kills only the owned child, awaits its real exit and never reports success', async () => {
    const r = await R.runLocalNodeChildPastDeadline();
    assert.equal(r.ok, false);
    assert.equal(r.reason, 'deadline');
    assert.equal(r.exited, true);
    assert.equal(r.uncertainRemote, true);
    assert.ok(r.signal === 'SIGTERM' || r.signal === 'SIGKILL');
  });

  it('a child that ignores SIGTERM is SIGKILLed after the grace and its exit is awaited', async () => {
    const script = "process.on('SIGTERM',()=>{});setInterval(()=>{},1000)";
    const out = await R.runOwnedChildToExit(spawn, process.execPath, ['-e', script], { stdio: 'ignore' }, R.createMonotonicDeadline(300), 150);
    assert.equal(out.reason, 'deadline');
    assert.equal(out.signal, 'SIGKILL');
    assert.equal(out.exited, true);
  });

  it('reports ordinary exit and non-zero exit distinctly', async () => {
    const dl = () => R.createMonotonicDeadline(10_000);
    const ok = await R.runOwnedChildToExit(spawn, process.execPath, ['-e', ''], { stdio: 'ignore' }, dl());
    assert.deepEqual([ok.ok, ok.reason, ok.exitCode], [true, 'exit', 0]);
    const bad = await R.runOwnedChildToExit(spawn, process.execPath, ['-e', 'process.exit(3)'], { stdio: 'ignore' }, dl());
    assert.deepEqual([bad.ok, bad.reason, bad.exitCode, bad.uncertainRemote], [false, 'nonzero-exit', 3, false]);
  });

  it('monotonic deadline and spawnSync ceiling', () => {
    let now = 0;
    const d = R.createMonotonicDeadline(10, () => now);
    assert.equal(d.expired(), false);
    now = 11;
    assert.equal(d.expired(), true);
    assert.throws(() => d.assertNotExpired(), /deadline-expired/);
    const r = R.spawnSyncWithinDeadline(spawnSync, process.execPath, ['-e', '1'], d);
    assert.equal(r.error.code, 'deadline-expired');
    assert.equal(r.status, null);
  });

  it('port-forward resolves only on the exact ready line and fails closed otherwise', async () => {
    const node = (script) => (cmd, argv, opts) => spawn(process.execPath, ['-e', script], opts);
    const base = { command: 'kubectl', argv: ['x'], localPort: 19000, servicePort: 8333 };
    const good = await R.startOwnedPortForward({ ...base, spawn: node("console.log('Forwarding from 127.0.0.1:19000 -> 8333');setInterval(()=>{},1000)") });
    assert.ok(good.child.pid > 0);
    good.stop();
    await assert.rejects(() => R.startOwnedPortForward({ ...base, spawn: node("console.log('Forwarding from 127.0.0.1:19001 -> 8333');setInterval(()=>{},1000)"), readyMs: 150 }), /ready-timeout/);
    await assert.rejects(() => R.startOwnedPortForward({ ...base, spawn: node('process.exit(1)'), readyMs: 2000 }), /exited/);
    await assert.rejects(() => R.startOwnedPortForward({ ...base, spawn: node("console.error('unable to listen on port');setInterval(()=>{},1000)"), readyMs: 2000 }), /conflict|exited/);
  });
});

describe('stopped-holder checkpoint validation and owned forward stop (R12-04 a)', () => {
  const ex = U(1);
  const cp = (over = {}) => ({
    format: T.CHECKPOINT_FORMAT, selection: { kind: 'case', id: 'c' }, phase: 'run', key: 'k', namespace: 'n',
    sqlStateDigest: 'a'.repeat(64), executorId: ex, originDelta: 0, ...over,
  });
  it('accepts exactly the strict shape and refuses forged, extra, oversized or malformed checkpoints', () => {
    assert.deepEqual(T.parseCheckpoint(cp()), cp());
    for (const bad of [
      cp({ extra: 1 }), cp({ phase: 'other' }), cp({ holderState: 'issued' }), cp({ attemptNumber: 3 }), cp({ holderState: undefined }), cp({ key: '' }), cp({ key: 'x'.repeat(5000) }), cp({ sqlStateDigest: 'zz' }),
      cp({ executorId: 'not-a-uuid' }), cp({ originDelta: -1 }), cp({ originDelta: 1.5 }), cp({ selection: { kind: 'x', id: 'c' } }),
      cp({ selection: { kind: 'case', id: 'c', more: 1 } }), [], null, 'text',
    ]) assert.throws(() => T.parseCheckpoint(bad), (e) => e instanceof T.NativeTargetError, JSON.stringify(bad)?.slice(0, 40));
  });

  it('startOwnedPortForward.stop resolves from the owned child exit; an unkillable child reports exited:false', async () => {
    const node = (code) => (cmd, argv, o) => spawn(process.execPath, ['-e', code], o);
    const base = { command: 'x', argv: [], localPort: 19000, servicePort: 8333 };
    const good = await R.startOwnedPortForward({ ...base, spawn: node("console.log('Forwarding from 127.0.0.1:19000 -> 8333');setInterval(()=>{},1000)") });
    assert.deepEqual(await good.stop(), { exited: true });
    assert.deepEqual(await good.stop(), { exited: true }, 'idempotent after exit');
    // SIGTERM and SIGKILL are swallowed by a fake child that never emits exit
    const { EventEmitter } = await import('node:events');
    const fake = new EventEmitter();
    fake.stdout = new EventEmitter(); fake.stderr = new EventEmitter(); fake.kill = () => true;
    const stuck = R.startOwnedPortForward({ ...base, killAfterMs: 20, spawn: () => fake });
    fake.stdout.emit('data', Buffer.from('Forwarding from 127.0.0.1:19000 -> 8333\n'));
    assert.deepEqual(await (await stuck).stop(), { exited: false });
  });
});

describe('returned-holder / attempt-cap / live-holder checkpoint gates (R12-04 b)', () => {
  const ex1 = U(1);
  const ex2 = U(2);
  const ex9 = U(9);
  const mk = (phase, executorId, over = {}) => ({
    format: T.CHECKPOINT_FORMAT, selection: { kind: 'case', id: 'c' }, phase, key: 'k', namespace: 'n', sqlStateDigest: 'a'.repeat(64), executorId, originDelta: 1, ...over,
  });
  const manifest = { manifestDigest: 'f'.repeat(64), nonce: '0123456789abcdef', sourceSha: 'a'.repeat(40) };
  const base = { format: T.JOURNAL_FORMAT ?? 'x', manifestDigest: manifest.manifestDigest, nonce: manifest.nonce, sourceSha: manifest.sourceSha, pendingRestart: false, holderUnknown: false };
  const exit = (executorId, phase) => ({ executorId, exitReceiptId: U(8), phase, exitCode: 0, signal: null, manifestDigest: manifest.manifestDigest });
  const sel = { kind: 'case', id: 'c' };
  const rcpt = (checkpoint) => ({ selection: sel, status: 'HOLD', reason: 'checkpoint-recorded', checkpoint });

  it('holderState and attemptNumber are optional, typed and round-trip; others are refused', () => {
    const c = mk('run', ex1, { holderState: 'returned', attemptNumber: 1 });
    assert.deepEqual(T.parseCheckpoint(c), c);
    assert.deepEqual(T.parseCheckpoint(mk('resume', ex2)), mk('resume', ex2));
  });

  it('second recovery ordinal needs BOTH prior exit receipts and closed phases; the third worker phase must be the single open one', () => {
    const cp2 = mk('resume', ex2, { attemptNumber: 2, holderState: 'stopped' });
    const closed = [{ phase: 'run', startedAt: 'a', endedAt: 'b' }, { phase: 'resume', startedAt: 'c', endedAt: 'd' }];
    const journal = { ...base, phases: [...closed, { phase: 'resume', startedAt: 'e' }], executors: [exit(ex1, 'run'), exit(ex2, 'resume')] };
    const ok = { manifest, journal, receipt: rcpt(cp2), selection: sel, recoveryWorkerOpen: true };
    assert.deepEqual(T.assertResumeCheckpoint(ok), cp2);
    const code = (over) => { try { T.assertResumeCheckpoint({ ...ok, ...over }); return 'no-refusal'; } catch (e) { return e.code; } };
    assert.equal(code({ journal: { ...journal, executors: [exit(ex2, 'resume')] } }), 'checkpoint-exit-unobserved');
    assert.equal(code({ journal: { ...journal, executors: [exit(ex1, 'run'), exit(ex2, 'run')] } }), 'checkpoint-exit-unobserved');
    assert.equal(code({ journal: { ...journal, phases: [closed[0], { phase: 'resume', startedAt: 'c' }, { phase: 'resume', startedAt: 'e' }] } }), 'holder-unknown');
    assert.equal(code({ journal: { ...journal, phases: closed } }), 'journal-phase-mismatch');
    assert.equal(code({ journal: { ...journal, holderUnknown: true } }), 'holder-unknown');
    assert.equal(code({ recoveryWorkerOpen: false }), 'journal-phase-mismatch');
    assert.equal(T.assertResumeCheckpoint({ manifest, journal: { ...journal, phases: closed }, receipt: rcpt(cp2), selection: sel }).executorId, ex2);
  });

  it('live-holder probe is legitimate only while the holder has NO exit receipt and its own phase is open beside the open holder phase', () => {
    const holder = mk('run', ex1);
    const journal = { ...base, phases: [{ phase: 'run', startedAt: 'a' }, { phase: 'resume', startedAt: 'b' }], executors: [] };
    const input = { manifest, journal, selection: sel, checkpoint: holder, executorId: ex9 };
    T.assertLiveHolderCheckpoint(input);
    const code = (over) => { try { T.assertLiveHolderCheckpoint({ ...input, ...over }); return 'no-refusal'; } catch (e) { return e.code; } };
    assert.equal(code({ journal: { ...journal, executors: [exit(ex1, 'run')] } }), 'live-holder-has-exit-receipt');
    assert.equal(code({ executorId: ex1 }), 'recovery-executor-not-fresh');
    assert.equal(code({ journal: { ...journal, phases: [{ phase: 'run', startedAt: 'a', endedAt: 'z' }, journal.phases[1]] } }), 'journal-phase-mismatch');
    assert.equal(code({ journal: { ...journal, phases: [journal.phases[0]] } }), 'journal-phase-mismatch');
    assert.equal(code({ journal: { ...journal, holderUnknown: true } }), 'holder-unknown');
    assert.equal(code({ checkpoint: mk('run', ex1, { selection: { kind: 'case', id: 'other' } }) }), 'checkpoint-mismatch');
  });
});

describe('strict journal integrity (phases, nesting, exit receipts) - R12-04 item 2', () => {
  const manifest = makeManifest();
  const sel = { kind: 'case', id: 'c' };
  const iso = (n) => new Date(Date.UTC(2026, 0, 1, 0, 0, n)).toISOString();
  const phase = (n, executorId, over = {}) => ({ phaseId: `phase-${n}`, phase: 'run', executorId, selection: sel, startedAt: iso(n * 10), ...over });
  const rcpt = (executorId, over = {}) => ({ executorId, exitReceiptId: U(String(executorId).charCodeAt(0) % 9 + 1) === executorId ? U(9) : `${executorId.slice(0, 35)}f`, phase: 'run', exitCode: 0, signal: null, manifestDigest: manifest.manifestDigest, ...over });
  const A = U(1);
  const B = U(2);
  const journalOf = (phases, executors) => ({ ...T.newJournal(manifest), phases, executors });
  const good = () => journalOf([phase(1, A, { endedAt: iso(11) }), phase(2, B, { phase: 'resume' })], [rcpt(A)]);
  const check = (j, over = {}) => T.assertJournalIntegrity(j, { selection: sel, allowOpen: 1, ...over });

  it('accepts a sequential journal and a contained live-holder probe', () => {
    check(good());
    const nested = journalOf([phase(1, A, { endedAt: iso(30) }), phase(2, B, { phase: 'resume', startedAt: iso(15), endedAt: iso(20) })], [rcpt(A), rcpt(B, { phase: 'resume' })]);
    check(nested, { nested: true, allowOpen: 0 });
  });

  const rejects = [
    ['duplicate phase id', () => journalOf([phase(1, A, { endedAt: iso(11) }), phase(1, B, { phase: 'resume' })], [rcpt(A)]), {}, 'journal-phase-duplicate-id'],
    ['duplicate executor id across phases', () => journalOf([phase(1, A, { endedAt: iso(11) }), phase(2, A, { phase: 'resume' })], [rcpt(A)]), {}, 'journal-executor-duplicate'],
    ['phase of another selection', () => journalOf([phase(1, A, { endedAt: iso(11), selection: { kind: 'case', id: 'other' } })], [rcpt(A)]), {}, 'journal-phase-selection'],
    ['receipt without a phase of that executor', () => ({ ...good(), executors: [rcpt(A), rcpt(U(3))] }), {}, 'journal-receipt-orphan'],
    ['receipt kind differs from its phase', () => ({ ...good(), executors: [rcpt(A, { phase: 'resume' })] }), {}, 'journal-receipt-orphan'],
    ['receipt for an unclosed phase', () => ({ ...good(), executors: [rcpt(A), rcpt(B, { phase: 'resume' })] }), {}, 'journal-receipt-orphan'],
    ['duplicate receipt for one executor', () => ({ ...good(), executors: [rcpt(A), rcpt(A)] }), {}, 'journal-receipt-duplicate'],
    ['neither exit code nor signal', () => ({ ...good(), executors: [rcpt(A, { exitCode: null, signal: null })] }), {}, 'journal-exit-evidence'],
    ['both exit code and signal', () => ({ ...good(), executors: [rcpt(A, { exitCode: 0, signal: 'SIGKILL' })] }), {}, 'journal-exit-evidence'],
    ['outcome contradicts the receipt', () => journalOf([phase(1, A, { endedAt: iso(11), outcome: 'worker-exit-0' })], [rcpt(A, { exitCode: 1 })]), {}, 'journal-exit-evidence'],
    ['unclosed phase when none may be open', () => good(), { allowOpen: 0 }, 'journal-phase-unclosed'],
    ['closed phase without a receipt', () => ({ ...good(), executors: [] }), {}, 'journal-phase-unreceipted'],
    ['probe not contained in the holder phase', () => journalOf([phase(1, A, { endedAt: iso(20) }), phase(2, B, { phase: 'resume', startedAt: iso(15), endedAt: iso(25) })], [rcpt(A), rcpt(B, { phase: 'resume' })]), { nested: true, allowOpen: 0 }, 'journal-phase-nesting'],
    ['overlapping sequential phases', () => journalOf([phase(1, A, { endedAt: iso(30) }), phase(2, B, { phase: 'resume', startedAt: iso(15), endedAt: iso(40) })], [rcpt(A), rcpt(B, { phase: 'resume' })]), { allowOpen: 0 }, 'journal-phase-nesting'],
  ];
  for (const [name, mk, opts, code] of rejects) {
    it(`rejects ${name}`, () => assert.throws(() => check(mk(), opts), refusal(code)));
  }
});
