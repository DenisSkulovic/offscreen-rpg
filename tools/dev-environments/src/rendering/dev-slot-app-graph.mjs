import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync, statSync } from 'node:fs';
import { basename, dirname, isAbsolute, relative, resolve } from 'node:path';
import { isCanonicalUuid } from '../domain/dev-agent-worker.mjs';
import { parseApiFoundationRef } from '../domain/dev-api-foundation.mjs';
import { DEV_CLUSTER_NAME } from '../domain/dev-worktree-allocator.mjs';
import {
  deriveDevNamespace,
  liveDevRegistryRoot,
  readExistingRegistryV2,
} from '../domain/dev-worktree-registry.mjs';
import {
  environmentSessionRoot,
  readEnvironmentSessionState,
} from '../domain/dev-environment-session.mjs';
import { observeProcessIncarnation } from '../domain/dev-process-identity.mjs';
import {
  D08_API_ENV,
  D08_LAUNCH_ENV,
  D08_NAMESPACE_ENV,
  D08_PORT_ENV,
  D08_WEB_ENV,
  encodeD08Handoff,
  isD08SlotId,
  readD08Handoff,
  validateD08SessionFixture,
} from '../domain/d08-fixture.mjs';
import { renderD08FixtureDocuments } from './d08-fixture-render.mjs';
import { DEV_CNPG_NAMESPACE } from '../../../../infra/platform/postgres/config.mjs';
import { DEV_S3_NAMESPACE } from '../../../../infra/platform/object-storage/dev-bootstrap.mjs';
import { deriveDevS3Tenant } from '../adapters/dev-s3-tenant.mjs';
import {
  DEV_SQL_POOL_MAX,
  deriveDevSqlTenant,
} from './dev-sql-tenant-contract.mjs';
import { localObjectStorageBinding } from '../../../../infra/platform/object-storage/binding.mjs';
import {
  renderWorkloadDocuments,
  validateAgentWorkerBinding,
  renderWorkloadYaml,
} from '../../../../infra/workloads/render.mjs';

const COOKIE_PREFIX = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/;
const RENDERED_WORKLOADS = ['game-web', 'game-api', 'game-worker'];
const HISTORICAL_SLOT_WORKLOADS = [
  ...RENDERED_WORKLOADS,
  'game-authority',
  'game-control',
  'game-executor',
  'game-relay',
];
const RETIRED_SLOT_DEPLOYMENTS = new Set([
  'game-authority',
  'game-control',
  'game-executor',
  'game-relay',
]);
const SERVICES = ['game-web', 'game-api'];
const LEGACY_NAMESPACES = ['lab-edge', 'lab-authority', 'lab-workers'];
const FORBIDDEN_SECRET_NAMES = ['postgres-superuser', 'seaweed-admin'];
/** Pod-local receipt root. /tmp is writable by the container user; /app is not. */
export const DEV_POD_RUNTIME_RECEIPT_DIR = '/tmp/offscreen-dev-runtime';

function refusal(id, detail) {
  const error = new Error(detail);
  error.code = id;
  return error;
}

export function deriveSlotCookiePrefix(slotId) {
  const names = deriveDevSqlTenant(slotId);
  if (!COOKIE_PREFIX.test(names.slotId))
    throw refusal('cookie-prefix', names.slotId);
  return names.slotId;
}

/**
 * Render one slot application graph. Secret values stay outside the documents.
 * @param {string} slotId
 * @param {{ schemaReady: boolean, ports: { game: number } }} input
 * @param {{ objectStorage?: import('../../../../infra/platform/object-storage/binding.mjs').validateObjectStorageBinding extends (v: infer V) => unknown ? V : never }} [options]
 */
export function renderDevSlotAppGraph(slotId, input, options = {}) {
  const sql = deriveDevSqlTenant(slotId);
  const s3 = deriveDevS3Tenant(slotId);
  const prefix = deriveSlotCookiePrefix(slotId);
  if (!input?.schemaReady)
    throw refusal('stale-schema', `${sql.slotId} schema gate is closed`);
  if (!Number.isInteger(input.ports?.game) || input.ports.game < 1)
    throw refusal('ports', 'game port is missing');
  const namespace = sql.appNamespace;
  const imageFor = (role) => `offscreen-dev-workspace:${sql.slotId}-${role}`;
  const appSecret = `${sql.slotId}-app`;
  const dbSecret = sql.runtimeSecret;
  const origin = `http://${namespace}.svc.cluster.local`;
  const api = `http://game-api.${namespace}.svc.cluster.local:3001`;
  const s3Endpoint = `http://object-store.${DEV_S3_NAMESPACE}.svc.cluster.local:8333`;
  const temporal = `temporal-frontend.offscreen-dev-temporal.svc.cluster.local:7233`;
  const temporalNamespace = namespace;

  const objectStorage =
    options.objectStorage ??
    localObjectStorageBinding({
      bucket: s3.bucket,
      endpoint: s3Endpoint,
      secretName: s3.secret,
    });

  const bindings = {
    slotId: sql.slotId,
    namespace,
    gamePort: input.ports.game,
    cookiePrefix: prefix,
    dbPoolMax: DEV_SQL_POOL_MAX,
    objectStorage,
    temporalAddress: temporal,
    temporalNamespace,
    dbSecret,
    appSecret,
    receiptDir: DEV_POD_RUNTIME_RECEIPT_DIR,
    images: {
      web: imageFor('web'),
      api: imageFor('api'),
      worker: imageFor('worker'),
    },
    schemaReady: true,
    apiOrigin: api,
  };
  // Dormant optional agent Deployment: only an explicit validated option adds
  // it; no current caller supplies it and no default is implied.
  const agentWorker = options.agentWorker;
  if (agentWorker !== undefined) {
    validateAgentWorkerBinding(agentWorker);
    bindings.agentWorker = agentWorker;
  }

  // Dormant optional api-foundation Deployment: dev-only, requires the explicit
  // Worker binding; no caller supplies it by default.
  const apiFoundation = options.apiFoundation;
  if (apiFoundation !== undefined) {
    if (agentWorker === undefined)
      throw refusal(
        'api-foundation-binding',
        'api-foundation requires the agent-worker binding',
      );
    validateApiFoundationRenderBinding(apiFoundation);
    if (apiFoundation.namespaceId !== agentWorker.namespaceId)
      throw refusal(
        'api-foundation-binding',
        'api-foundation namespaceId differs from the Worker',
      );
    bindings.apiFoundation = apiFoundation;
  }

  const documents = renderWorkloadDocuments({
    profile: 'development',
    section: 'all',
    bindings,
  });
  assertRenderedGraph(documents, sql.slotId, { agentWorker, apiFoundation });
  // Only the explicit cold flag may transform; there is no enabled option here.
  const finalDocuments =
    options.d08ColdZero === true
      ? renderD08FixtureDocuments(documents, null, 'cold-zero')
      : documents;
  return {
    slotId: sql.slotId,
    namespace,
    images: bindings.images,
    cookiePrefix: prefix,
    appSecret,
    dbSecret,
    s3Secret: s3.secret,
    objectStorage,
    origin,
    documents: finalDocuments,
  };
}

export function assertRenderedGraph(documents, slotId, options = {}) {
  const agentWorker = options.agentWorker;
  const namespace = deriveDevNamespace(slotId);
  const text = JSON.stringify(documents);
  for (const legacy of LEGACY_NAMESPACES) {
    if (text.includes(legacy)) throw refusal('legacy-namespace', legacy);
  }
  if (
    text.includes('TEMPORAL_NAMESPACE":"default"') ||
    text.includes('"value":"default"')
  ) {
    throw refusal('temporal-default', slotId);
  }
  for (const forbidden of [
    deriveDevSqlTenant(slotId).migrationSecret,
    ...FORBIDDEN_SECRET_NAMES,
    'admin',
  ]) {
    if (text.includes(`"name":"${forbidden}"`))
      throw refusal('admin-leak', forbidden);
  }
  const names = documents
    .filter((item) => item.kind === 'Deployment')
    .map((item) => item.metadata.name);
  const apiFoundation = options.apiFoundation;
  const expectedWorkloads = [
    ...RENDERED_WORKLOADS,
    ...(agentWorker ? ['agent-worker'] : []),
    ...(apiFoundation ? ['api-foundation'] : []),
  ];
  if (names.join() !== expectedWorkloads.join())
    throw refusal('workloads', names.join());
  const services = documents
    .filter((item) => item.kind === 'Service')
    .map((item) => item.metadata.name);
  if (services.join() !== SERVICES.join())
    throw refusal('services', services.join());
  for (const item of documents) {
    if (item.metadata.namespace && item.metadata.namespace !== namespace)
      throw refusal('foreign-namespace', item.metadata.name);
    if (item.kind === 'Deployment' && item.metadata.name === 'agent-worker') {
      const pod = item.spec.template.spec;
      if (
        !agentWorker ||
        pod.containers.length !== 1 ||
        pod.containers[0].image !== agentWorker.ref ||
        JSON.stringify(pod).includes('secretKeyRef')
      ) {
        throw refusal('image', item.metadata.name);
      }
      continue;
    }
    if (item.kind === 'Deployment' && item.metadata.name === 'game-web') {
      // Web binds only the explicit profile + derived namespace keys; no origin.
      const env = new Map(
        item.spec.template.spec.containers[0].env.map((e) => [e.name, e.value]),
      );
      if (
        env.get('OFFSCREEN_WEB_PROFILE') !== 'dev-slot' ||
        env.get('OFFSCREEN_DEV_SLOT') !== slotId ||
        env.get('OFFSCREEN_WEB_API_NAMESPACE') !== namespace ||
        env.has('API_PROXY_ORIGIN') ||
        env.has('API_INTERNAL_ORIGIN')
      ) {
        throw refusal('web-binding', slotId);
      }
    }
    if (item.kind === 'Deployment' && item.metadata.name === 'game-worker') {
      const pod = item.spec.template.spec;
      const container = pod.containers[0];
      const podText = JSON.stringify(pod);
      if (
        container.name !== 'worker' ||
        container.image !== `offscreen-dev-workspace:${slotId}-worker` ||
        container.workingDir !== '/app/apps/worker' ||
        pod.terminationGracePeriodSeconds !== 60 ||
        podText.includes('secretKeyRef') ||
        podText.includes('envFrom')
      ) {
        throw refusal('worker-binding', slotId);
      }
      const env = new Map(container.env.map((e) => [e.name, e.value]));
      if (
        env.get('WORKER_ROLE') !== 'temporal-probe' ||
        env.get('TEMPORAL_TASK_QUEUE') !== 'offscreen-worker-probe' ||
        env.get('TEMPORAL_NAMESPACE') !== namespace ||
        env.get('OFFSCREEN_DEV_SLOT') !== slotId ||
        env.get('OFFSCREEN_DEV_WATCHED_COMPILATION') !== '1' ||
        env.get('OFFSCREEN_DEV_RUNTIME_RECEIPT_DIR') !== DEV_POD_RUNTIME_RECEIPT_DIR
      ) {
        throw refusal('worker-env', slotId);
      }
      const command = container.command ?? [];
      if (
        command[0] !== 'node' ||
        command[1] !==
          '/app/tools/dev-environments/runtime/compile-watch.mjs' ||
        command[2] !== 'worker' ||
        command[3] !== 'dist/main.js'
      ) {
        throw refusal('worker-command', slotId);
      }
      const healthPort = container.ports?.find((p) => p.name === 'health');
      if (healthPort?.containerPort !== 3003) {
        throw refusal('worker-port', slotId);
      }
      const resources = container.resources ?? {};
      if (
        resources.requests?.cpu !== '100m' ||
        resources.requests?.memory !== '256Mi' ||
        resources.limits?.memory !== '768Mi'
      ) {
        throw refusal('worker-resources', slotId);
      }
    }
    if (item.kind === 'Deployment' && item.metadata.name === 'api-foundation') {
      const pod = item.spec.template.spec;
      const podText = JSON.stringify(pod);
      if (
        !apiFoundation ||
        item.spec.replicas !== apiFoundation.replicas ||
        item.spec.strategy?.type !== 'Recreate' ||
        pod.containers.length !== 1 ||
        pod.containers[0].name !== 'api-foundation' ||
        pod.containers[0].image !== apiFoundation.ref ||
        pod.containers[0].imagePullPolicy !== 'Never' ||
        pod.automountServiceAccountToken !== false ||
        pod.enableServiceLinks !== false ||
        pod.containers[0].ports !== undefined ||
        pod.containers[0].envFrom !== undefined ||
        podText.includes('secretKeyRef') ||
        podText.includes('hostPort')
      ) {
        throw refusal('image', item.metadata.name);
      }
      continue;
    }
    if (
      item.kind === 'Deployment' &&
      !String(item.spec.template.spec.containers[0].image).startsWith(
        `offscreen-dev-workspace:${slotId}-`,
      )
    ) {
      throw refusal('image', item.metadata.name);
    }
  }
  return true;
}

const API_RENDER_KEYS = ['namespaceId', 'ref', 'replicas'];

/** Exact {ref,namespaceId,replicas}: full API ref, lowercase UUID, 0/1/3. */
function validateApiFoundationRenderBinding(value) {
  if (
    !value ||
    typeof value !== 'object' ||
    Array.isArray(value) ||
    Object.keys(value).sort().join() !== API_RENDER_KEYS.join()
  )
    throw refusal(
      'api-foundation-binding',
      'api-foundation binding must contain exactly its three fields',
    );
  if (parseApiFoundationRef(value.ref) === null)
    throw refusal(
      'api-foundation-binding',
      'api-foundation ref must be an exact artifact ref',
    );
  if (!isCanonicalUuid(value.namespaceId))
    throw refusal(
      'api-foundation-binding',
      'api-foundation namespaceId invalid',
    );
  if (![0, 1, 3].includes(value.replicas))
    throw refusal(
      'api-foundation-binding',
      'api-foundation replicas must be 0, 1 or 3',
    );
}

const CLUSTER_METADATA = [
  'resourceVersion',
  'uid',
  'managedFields',
  'status',
  'generation',
];

/** Owner-only internal env for the optional agent-worker Tilt render. */
export const AGENT_TILT_ENV = Object.freeze({
  binding: 'OFFSCREEN_DEV_AGENT_BINDING',
  manifest: 'OFFSCREEN_DEV_AGENT_MANIFEST',
  manifestSha256: 'OFFSCREEN_DEV_AGENT_MANIFEST_SHA256',
});
/** Owner-only internal env for the optional api-foundation Tilt render. */
export const API_FOUNDATION_TILT_ENV = Object.freeze({
  binding: 'OFFSCREEN_DEV_API_FOUNDATION_BINDING',
  manifest: 'OFFSCREEN_DEV_API_FOUNDATION_MANIFEST',
  manifestSha256: 'OFFSCREEN_DEV_API_FOUNDATION_MANIFEST_SHA256',
});
const API_TILT_BINDING_KEYS = [
  'deploymentUid',
  'namespace',
  'namespaceId',
  'namespaceUid',
  'ref',
  'replicas',
  'slotId',
];
const AGENT_TILT_BINDING_KEYS = [
  'bundleSha256',
  'deploymentUid',
  'memoryProfile',
  'namespace',
  'namespaceId',
  'namespaceUid',
  'ref',
  'replicas',
  'slotId',
];

/**
 * Verify the owner-produced optional binding and frozen manifest bytes.
 * Returns null when no optional env is present; any partial, malformed,
 * foreign or hash-mismatched input refuses. Runs on every render.
 *
 * @param {NodeJS.ProcessEnv} env
 * @param {string} slotId
 * @param {string} namespace
 * @param {{ readFile?: typeof readFileSync, stat?: typeof statSync }} [io]
 */
export function readFrozenAgentManifest(env, slotId, namespace, io = {}) {
  const raw = Object.values(AGENT_TILT_ENV).map((k) => env[k] ?? '');
  if (raw.every((v) => v === '')) return null;
  const bad = (detail) => refusal('agent-binding', detail);
  if (raw.some((v) => v === ''))
    throw bad('incomplete agent-worker Tilt environment');
  let binding;
  try {
    binding = JSON.parse(env[AGENT_TILT_ENV.binding]);
  } catch {
    throw bad('agent-worker binding is not JSON');
  }
  if (
    !binding ||
    typeof binding !== 'object' ||
    Array.isArray(binding) ||
    Object.keys(binding).sort().join() !== AGENT_TILT_BINDING_KEYS.join()
  )
    throw bad('agent-worker binding must contain exactly its nine fields');
  if (binding.slotId !== slotId || binding.namespace !== namespace)
    throw bad('agent-worker binding belongs to another slot');
  if (
    !isCanonicalUuid(binding.namespaceUid) ||
    !isCanonicalUuid(binding.deploymentUid)
  )
    throw bad('agent-worker binding identity is invalid');
  if (binding.replicas !== 1 && binding.replicas !== 2)
    throw bad('active agent-worker replicas must be 1 or 2');
  try {
    validateAgentWorkerBinding({
      ref: binding.ref,
      bundleSha256: binding.bundleSha256,
      namespaceId: binding.namespaceId,
      replicas: binding.replicas,
      memoryProfile: binding.memoryProfile,
    });
  } catch (error) {
    throw bad(error.message);
  }
  const expectedSha = env[AGENT_TILT_ENV.manifestSha256];
  if (!/^[0-9a-f]{64}$/.test(expectedSha))
    throw bad('agent-worker manifest hash is invalid');
  const path = env[AGENT_TILT_ENV.manifest];
  if (
    basename(path) !== `${slotId}.json` ||
    basename(dirname(path)) !== 'agent-worker'
  )
    throw bad('agent-worker manifest path is not the owner-private slot file');
  let text;
  try {
    const st = (io.stat ?? statSync)(path);
    if (!st.isFile() || (st.mode & 0o077) !== 0) throw new Error('mode');
    text = (io.readFile ?? readFileSync)(path, 'utf8');
  } catch {
    throw bad('agent-worker manifest is unreadable or not owner-private');
  }
  if (createHash('sha256').update(text).digest('hex') !== expectedSha)
    throw bad('agent-worker manifest bytes do not match the frozen hash');
  let doc;
  try {
    doc = JSON.parse(text);
  } catch {
    throw bad('agent-worker manifest is not JSON');
  }
  const pod = doc?.spec?.template?.spec;
  const container = pod?.containers?.[0];
  const envValue = (name) =>
    (container?.env ?? []).find((e) => e.name === name)?.value;
  const labels = doc?.metadata?.labels ?? {};
  if (
    doc?.kind !== 'Deployment' ||
    doc.apiVersion !== 'apps/v1' ||
    doc.metadata?.name !== 'agent-worker' ||
    doc.metadata.namespace !== namespace ||
    labels['offscreen.dev/slot'] !== slotId ||
    labels['offscreen.dev/owner'] !== 'offscreen-dev' ||
    doc.metadata.uid !== undefined ||
    doc.spec?.replicas !== binding.replicas ||
    pod?.containers?.length !== 1 ||
    container.image !== binding.ref ||
    envValue('OFFSCREEN_AGENT_NAMESPACE_ID') !== binding.namespaceId ||
    envValue('OFFSCREEN_AGENT_BUNDLE_SHA256') !== binding.bundleSha256 ||
    envValue('OFFSCREEN_AGENT_NAMESPACE') !== namespace ||
    JSON.stringify(pod).includes('secretKeyRef')
  )
    throw bad('agent-worker manifest does not match its binding or slot');
  return { binding, document: doc };
}

function canonicalJson(v) {
  if (Array.isArray(v)) return v.map(canonicalJson);
  if (v && typeof v === 'object')
    return Object.fromEntries(
      Object.keys(v)
        .sort()
        .map((k) => [k, canonicalJson(v[k])]),
    );
  return v;
}

/**
 * Verify the owner-produced optional api-foundation binding and frozen
 * manifest bytes. Null when no env is present; partial, malformed, foreign,
 * hash-mismatched or non-chart-equal input refuses.
 *
 * @param {NodeJS.ProcessEnv} env
 * @param {string} slotId
 * @param {string} namespace
 * @param {{ readFile?: typeof readFileSync, stat?: typeof statSync }} [io]
 */
export function readFrozenApiFoundationManifest(
  env,
  slotId,
  namespace,
  io = {},
) {
  const raw = Object.values(API_FOUNDATION_TILT_ENV).map((k) => env[k] ?? '');
  if (raw.every((v) => v === '')) return null;
  const bad = (detail) => refusal('api-foundation-binding', detail);
  if (raw.some((v) => v === ''))
    throw bad('incomplete api-foundation Tilt environment');
  let binding;
  try {
    binding = JSON.parse(env[API_FOUNDATION_TILT_ENV.binding]);
  } catch {
    throw bad('api-foundation binding is not JSON');
  }
  if (
    !binding ||
    typeof binding !== 'object' ||
    Array.isArray(binding) ||
    Object.keys(binding).sort().join() !== API_TILT_BINDING_KEYS.join()
  )
    throw bad('api-foundation binding must contain exactly its seven fields');
  if (binding.slotId !== slotId || binding.namespace !== namespace)
    throw bad('api-foundation binding belongs to another slot');
  if (
    !isCanonicalUuid(binding.namespaceUid) ||
    !isCanonicalUuid(binding.deploymentUid)
  )
    throw bad('api-foundation binding identity is invalid');
  try {
    validateApiFoundationRenderBinding({
      ref: binding.ref,
      namespaceId: binding.namespaceId,
      replicas: binding.replicas,
    });
  } catch (error) {
    throw bad(error.message);
  }
  const expectedSha = env[API_FOUNDATION_TILT_ENV.manifestSha256];
  if (!/^[0-9a-f]{64}$/.test(expectedSha))
    throw bad('api-foundation manifest hash is invalid');
  const path = env[API_FOUNDATION_TILT_ENV.manifest];
  if (
    basename(path) !== `${slotId}.json` ||
    basename(dirname(path)) !== 'api-foundation'
  )
    throw bad(
      'api-foundation manifest path is not the owner-private slot file',
    );
  let text;
  try {
    const st = (io.stat ?? statSync)(path);
    if (!st.isFile() || (st.mode & 0o077) !== 0) throw new Error('mode');
    text = (io.readFile ?? readFileSync)(path, 'utf8');
  } catch {
    throw bad('api-foundation manifest is unreadable or not owner-private');
  }
  if (createHash('sha256').update(text).digest('hex') !== expectedSha)
    throw bad('api-foundation manifest bytes do not match the frozen hash');
  let doc;
  try {
    doc = JSON.parse(text);
  } catch {
    throw bad('api-foundation manifest is not JSON');
  }
  const labels = doc?.metadata?.labels ?? {};
  if (
    doc?.kind !== 'Deployment' ||
    doc.apiVersion !== 'apps/v1' ||
    doc.metadata?.name !== 'api-foundation' ||
    doc.metadata.namespace !== namespace ||
    labels['offscreen.dev/slot'] !== slotId ||
    labels['offscreen.dev/owner'] !== 'offscreen-dev' ||
    doc.metadata.uid !== undefined ||
    doc.spec?.replicas !== binding.replicas ||
    doc.spec?.template?.spec?.containers?.length !== 1 ||
    doc.spec.template.spec.containers[0].image !== binding.ref
  )
    throw bad('api-foundation manifest does not match its binding or slot');
  return { binding, document: doc };
}

const D08_CHILD_WAIT_MS = 5000;
const D08_CHILD_POLL_MS = 25;
const D08_RESERVED_AMBIENT = [
  D08_API_ENV,
  D08_WEB_ENV,
  D08_NAMESPACE_ENV,
  D08_PORT_ENV,
];
const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

function d08Refusal() {
  return refusal('d08-render', 'D08 fixture admission refused');
}

function d08Defaults(io) {
  const registryRoot = io.registryRoot ?? liveDevRegistryRoot();
  const sessionRoot = environmentSessionRoot(registryRoot);
  return {
    registryRoot,
    sessionRoot,
    readOwner:
      io.readOwner ??
      ((root, slotId) =>
        readExistingRegistryV2(root).environmentsById?.[slotId] ?? null),
    readSession:
      io.readSession ??
      ((root, slotId) =>
        readEnvironmentSessionState(environmentSessionRoot(root), slotId)),
    readNamespace:
      io.readNamespace ??
      ((slotId, namespace) => {
        const result = spawnSync(
          'kubectl',
          [
            '--context',
            `kind-${DEV_CLUSTER_NAME}`,
            '--request-timeout=5s',
            'get',
            'namespace',
            namespace,
            '-o',
            'json',
          ],
          { encoding: 'utf8', timeout: 5000, maxBuffer: 1 << 20 },
        );
        if (result.status !== 0 || typeof result.stdout !== 'string')
          return null;
        try {
          const doc = JSON.parse(result.stdout);
          return {
            name: doc.metadata?.name,
            uid: doc.metadata?.uid,
            labels: doc.metadata?.labels ?? {},
            deleting: doc.metadata?.deletionTimestamp !== undefined,
          };
        } catch {
          return null;
        }
      }),
    readHandoff:
      io.readHandoff ??
      ((root, session, owner, namespaceUid) =>
        readD08Handoff(
          environmentSessionRoot(root),
          session,
          owner,
          namespaceUid,
        )),
    observeProcess:
      io.observeProcess ?? ((identity) => observeProcessIncarnation(identity)),
    cwd: io.cwd ?? (() => process.cwd()),
    now: io.now ?? (() => Number(process.hrtime.bigint() / 1000000n)),
    wait:
      io.wait ??
      ((ms) => {
        Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
      }),
  };
}

/** Selected Tilt identity from pending child or published pair, else null. */
function d08TiltIdentity(session) {
  const pending = session.pendingSpawn;
  if (pending && pending.kind === 'tilt') return pending.child ?? null;
  if (
    Number.isInteger(session.pid) &&
    session.pid > 0 &&
    typeof session.processStartTicks === 'string'
  )
    return { pid: session.pid, processStartTicks: session.processStartTicks };
  return null;
}

/**
 * One consistent read of owner, session, namespace and handoff for the exact
 * launch. Throws a static refusal on any unknown/drift; never returns IDs in text.
 */
function d08ReadAdmission(d, launchId, slotId, namespace, gamePort, labels) {
  const bad = d08Refusal;
  let owner;
  let state;
  let ns;
  try {
    owner = d.readOwner(d.registryRoot, slotId);
    state = d.readSession(d.registryRoot, slotId);
    ns = d.readNamespace(slotId, namespace);
  } catch {
    throw bad();
  }
  if (!owner || !state || state.state !== 'present' || !ns) throw bad();
  const session = state.session;
  if (
    owner.slotId !== slotId ||
    owner.namespace !== namespace ||
    owner.cluster !== DEV_CLUSTER_NAME ||
    owner.ports?.game !== gamePort ||
    typeof owner.worktreePath !== 'string' ||
    session.slotId !== slotId ||
    session.namespace !== namespace ||
    session.checkoutPath !== owner.worktreePath ||
    session.gamePort !== gamePort ||
    session.tiltPort !== owner.ports?.tilt
  )
    throw bad();
  // The renderer runs from the attached checkout of this exact owner.
  const rel = relative(owner.worktreePath, resolve(d.cwd()));
  if (rel.startsWith('..') || isAbsolute(rel)) throw bad();
  let fixture;
  try {
    fixture = validateD08SessionFixture(session, owner);
  } catch {
    throw bad();
  }
  if (
    !fixture ||
    fixture.launchId !== launchId ||
    (fixture.phase !== 'pending' && fixture.phase !== 'active')
  )
    throw bad();
  const pending = session.pendingSpawn;
  const pendingTilt = !!pending && pending.kind === 'tilt';
  if (pending && !pendingTilt && pending.kind !== 'forward') throw bad();
  if (pendingTilt && pending.attemptId !== launchId) throw bad();
  if (
    (session.parked === true ||
      session.released === true ||
      session.parkIncomplete === true) &&
    !pendingTilt
  )
    throw bad();
  // Namespace identity: exact name, UID, canonical labels, not terminating.
  if (
    ns.name !== namespace ||
    ns.deleting === true ||
    ns.uid !== fixture.namespaceUid ||
    Object.entries(labels).some(([k, v]) => ns.labels?.[k] !== v) ||
    !UUID_RE.test(String(ns.uid))
  )
    throw bad();
  return { owner, session, fixture, nsUid: ns.uid, pendingTilt };
}

function d08SameAdmission(a, b) {
  const ia = d08TiltIdentity(a.session);
  const ib = d08TiltIdentity(b.session);
  return (
    ia !== null &&
    ib !== null &&
    ia.pid === ib.pid &&
    ia.processStartTicks === ib.processStartTicks &&
    a.fixture.launchId === b.fixture.launchId &&
    a.fixture.namespaceUid === b.fixture.namespaceUid &&
    a.fixture.handoffSha256 === b.fixture.handoffSha256 &&
    a.nsUid === b.nsUid &&
    JSON.stringify(canonicalJson(a.owner)) ===
      JSON.stringify(canonicalJson(b.owner))
  );
}

/**
 * Frozen S3b admission. Returns the verified handoff only for an exact live,
 * current same-launch pending/active selected launch; otherwise a static refusal.
 */
function admitD08Launch(
  env,
  io,
  slotId,
  namespace,
  gamePort,
  launchId,
  labels,
) {
  if (!labels) throw d08Refusal();
  const d = d08Defaults(io);
  const bad = d08Refusal;
  if (!UUID_RE.test(launchId) || !isD08SlotId(slotId)) throw bad();
  let first = d08ReadAdmission(
    d,
    launchId,
    slotId,
    namespace,
    gamePort,
    labels,
  );
  // Known live Tilt child; bounded wait before first render only.
  const deadline = d.now() + D08_CHILD_WAIT_MS;
  while (d08TiltIdentity(first.session) === null) {
    if (!first.pendingTilt || d.now() >= deadline) throw bad();
    d.wait(D08_CHILD_POLL_MS);
    const next = d08ReadAdmission(
      d,
      launchId,
      slotId,
      namespace,
      gamePort,
      labels,
    );
    if (
      !next.pendingTilt ||
      next.session.pendingSpawn.attemptId !==
        first.session.pendingSpawn.attemptId ||
      next.fixture.handoffSha256 !== first.fixture.handoffSha256
    )
      throw bad();
    first = next;
  }
  const identity = d08TiltIdentity(first.session);
  const lease = first.owner.lease ?? null;
  if (
    lease &&
    (lease.pid !== identity.pid ||
      String(lease.startTimeJiffies) !== identity.processStartTicks)
  )
    throw bad();
  if (d.observeProcess(identity)?.state !== 'owned') throw bad();
  let handoff;
  try {
    handoff = d.readHandoff(
      d.registryRoot,
      first.session,
      first.owner,
      first.nsUid,
    );
  } catch {
    throw bad();
  }
  if (
    !handoff ||
    handoff.launchId !== launchId ||
    handoff.slotId !== slotId ||
    handoff.namespace !== namespace ||
    handoff.gamePort !== gamePort ||
    handoff.checkoutPath !== first.owner.worktreePath ||
    createHash('sha256').update(encodeD08Handoff(handoff)).digest('hex') !==
      first.fixture.handoffSha256
  )
    throw bad();
  return {
    handoff,
    /** Reread everything immediately before output; refuse on any drift. */
    recheck() {
      const again = d08ReadAdmission(
        d,
        launchId,
        slotId,
        namespace,
        gamePort,
        labels,
      );
      if (!d08SameAdmission(first, again)) throw bad();
      if (d.observeProcess(d08TiltIdentity(again.session))?.state !== 'owned')
        throw bad();
      let reread;
      try {
        reread = d.readHandoff(
          d.registryRoot,
          again.session,
          again.owner,
          again.nsUid,
        );
      } catch {
        throw bad();
      }
      if (
        createHash('sha256').update(encodeD08Handoff(reread)).digest('hex') !==
        first.fixture.handoffSha256
      )
        throw bad();
    },
  };
}

/** Without a launch marker: ordinary disabled graph, never with retained fixture state. */
function assertNoRetainedD08(env, io, slotId) {
  const d = d08Defaults(io);
  let state;
  try {
    state = d.readSession(d.registryRoot, slotId);
  } catch {
    throw d08Refusal();
  }
  if (!state || state.state === 'missing') return;
  if (state.state !== 'present') throw d08Refusal();
  let fixture;
  try {
    fixture = validateD08SessionFixture(state.session);
  } catch {
    throw d08Refusal();
  }
  if (fixture && fixture.phase !== 'disabled') throw d08Refusal();
}

/**
 * Declarative Deployments for a slot Tilt session. Read-only: no tenants, secrets, or kubectl.
 * The optional agent-worker joins only through the owner-verified frozen manifest.
 * @param {NodeJS.ProcessEnv} [env]
 * @param {{ readFile?: typeof readFileSync, stat?: typeof statSync }} [io]
 */
export function renderTiltDeploymentDocuments(env = process.env, io = {}) {
  const slotId = env.OFFSCREEN_DEV_SLOT?.trim() ?? '';
  const namespace = env.OFFSCREEN_DEV_NAMESPACE?.trim() ?? '';
  const gamePort = Number(env.OFFSCREEN_DEV_GAME_PORT);
  if (!slotId.startsWith('dev-'))
    throw refusal('slot', 'OFFSCREEN_DEV_SLOT must name a dev slot');
  if (!namespace)
    throw refusal('namespace', 'OFFSCREEN_DEV_NAMESPACE is required');
  const expected = deriveDevNamespace(slotId);
  if (namespace !== expected)
    throw refusal('namespace-mismatch', `${namespace} is not ${expected}`);
  if (!Number.isInteger(gamePort) || gamePort < 1)
    throw refusal('ports', 'OFFSCREEN_DEV_GAME_PORT is required');
  // Reserved D08 names are never selection input; only the launch marker is.
  if (D08_RESERVED_AMBIENT.some((name) => env[name] !== undefined))
    throw d08Refusal();
  const graph = renderDevSlotAppGraph(slotId, {
    schemaReady: true,
    ports: { game: gamePort },
  });
  if (graph.namespace !== namespace)
    throw refusal('namespace-mismatch', graph.namespace);
  const nsDoc = graph.documents.find((item) => item.kind === 'Namespace');
  const launchId = env[D08_LAUNCH_ENV];
  const admission =
    launchId === undefined
      ? null
      : admitD08Launch(
          env,
          io,
          slotId,
          namespace,
          gamePort,
          launchId,
          nsDoc?.metadata?.labels,
        );
  if (admission === null) assertNoRetainedD08(env, io, slotId);
  const hasAgentEnv = Object.values(AGENT_TILT_ENV).some(
    (key) => String(env[key] ?? '').trim() !== '',
  );
  const hasApiEnv = Object.values(API_FOUNDATION_TILT_ENV).some(
    (key) => String(env[key] ?? '').trim() !== '',
  );
  if (hasAgentEnv) {
    throw refusal(
      'agent-worker-retired',
      'the synthetic agent-worker experiment is retired; frozen manifest rendering is unavailable',
    );
  }
  if (hasApiEnv) {
    throw refusal(
      'api-foundation-retired',
      'the private API foundation experiment is retired; frozen manifest rendering is unavailable',
    );
  }
  const agent = null;
  const api = null;
  if (admission && (agent || api)) throw d08Refusal();
  if (api) {
    // The frozen role must be the exact chart render for this binding, never a
    // hand-edited template, and never without the verified compatible Worker.
    if (!agent || agent.binding.namespaceId !== api.binding.namespaceId)
      throw refusal(
        'api-foundation-binding',
        'api-foundation requires the verified agent-worker with the same namespaceId',
      );
    const rendered = renderDevSlotAppGraph(
      slotId,
      { schemaReady: true, ports: { game: gamePort } },
      {
        agentWorker: {
          ref: agent.binding.ref,
          bundleSha256: agent.binding.bundleSha256,
          namespaceId: agent.binding.namespaceId,
          replicas: agent.binding.replicas,
          memoryProfile: agent.binding.memoryProfile,
        },
        apiFoundation: {
          ref: api.binding.ref,
          namespaceId: api.binding.namespaceId,
          replicas: api.binding.replicas,
        },
      },
    );
    const expectedApi = rendered.documents.find(
      (item) =>
        item.kind === 'Deployment' && item.metadata.name === 'api-foundation',
    );
    if (
      !expectedApi ||
      rendered.documents.some(
        (item) =>
          item.kind === 'Service' && item.metadata?.name === 'api-foundation',
      ) ||
      JSON.stringify(canonicalJson(expectedApi)) !==
        JSON.stringify(canonicalJson(api.document))
    )
      throw refusal(
        'api-foundation-binding',
        'api-foundation manifest differs from the rendered role template',
      );
  }
  const documents = admission
    ? renderD08FixtureDocuments(graph.documents, admission.handoff, 'enabled')
    : graph.documents;
  if (admission) admission.recheck();
  return [
    ...documents.filter((item) => item.kind === 'Deployment'),
    ...(agent ? [agent.document] : []),
    ...(api ? [api.document] : []),
  ];
}

export function renderTiltDeploymentYaml(env = process.env, io = {}) {
  const documents = renderTiltDeploymentDocuments(env, io);
  const text = JSON.stringify(documents);
  for (const field of CLUSTER_METADATA) {
    if (text.includes(`"${field}"`)) throw refusal('cluster-metadata', field);
  }
  return renderWorkloadYaml(documents);
}

/**
 * Cold start may create missing Deployments once. Names already present stay
 * with Tilt; this pass does not rewrite their Pod templates.
 * @param {Array<{ kind?: string, metadata?: { name?: string } }>} documents
 * @param {string[]} existingDeploymentNames
 */
export function selectColdStartDocuments(
  documents,
  existingDeploymentNames = [],
) {
  for (const document of documents) {
    if (document.kind !== 'Deployment') continue;
    const name = document.metadata?.name ?? '';
    if (RETIRED_SLOT_DEPLOYMENTS.has(name)) {
      throw refusal(
        'retired-workload',
        `obsolete worker Deployment refused: ${name}`,
      );
    }
  }
  const existing = new Set(existingDeploymentNames);
  return documents.filter((document) => {
    if (document.kind === 'Namespace') return false;
    if (document.kind === 'Deployment') {
      // The optional api-foundation role is never part of the bulk create.
      if (document.metadata?.name === 'api-foundation') return false;
      return !existing.has(document.metadata?.name ?? '');
    }
    return true;
  });
}

/**
 * @param {{ items?: Array<{ kind?: string, metadata?: { name?: string, labels?: Record<string, string> } }> }} inventory
 * @param {string} slotId
 */
export function validateOwnedSlotInventory(inventory, slotId, options = {}) {
  const optional = options.agentWorker ?? null;
  const optionalApi = options.apiFoundation ?? null;
  let optionalSeen = false;
  let optionalApiSeen = false;
  const items = inventory?.items;
  if (!Array.isArray(items)) {
    return {
      ok: false,
      id: 'workload-inventory',
      detail: 'owned workload inventory read malformed',
    };
  }
  for (const item of items) {
    const name = item.metadata?.name ?? '';
    const kind = item.kind ?? '';
    const labels = item.metadata?.labels ?? {};
    if (kind === 'Deployment' && optional && name === 'agent-worker') {
      // Retained optional role: exact recorded UID, ownership labels and zero
      // replicas. Never adopted by name or label alone.
      if (
        labels['offscreen.dev/slot'] !== slotId ||
        labels['offscreen.dev/owner'] !== 'offscreen-dev'
      ) {
        return {
          ok: false,
          id: 'workload-inventory',
          detail: `managed-name collision ${name}`,
        };
      }
      if (
        typeof optional.deploymentUid !== 'string' ||
        item.metadata?.uid !== optional.deploymentUid
      ) {
        return {
          ok: false,
          id: 'agent-worker-uid',
          detail:
            'agent-worker Deployment UID does not match the retained record',
        };
      }
      if (optional.requireZero !== false && item.spec?.replicas !== 0) {
        return {
          ok: false,
          id: 'agent-worker-replicas',
          detail: 'retained agent-worker Deployment is not at zero replicas',
        };
      }
      optionalSeen = true;
      continue;
    }
    if (kind === 'Deployment' && name === 'api-foundation') {
      if (!optionalApi) {
        return {
          ok: false,
          id: 'api-foundation-foreign',
          detail: 'api-foundation Deployment exists without a retained record',
        };
      }
      if (
        labels['offscreen.dev/slot'] !== slotId ||
        labels['offscreen.dev/owner'] !== 'offscreen-dev'
      ) {
        return {
          ok: false,
          id: 'workload-inventory',
          detail: `managed-name collision ${name}`,
        };
      }
      if (
        typeof optionalApi.deploymentUid !== 'string' ||
        item.metadata?.uid !== optionalApi.deploymentUid
      ) {
        return {
          ok: false,
          id: 'api-foundation-uid',
          detail:
            'api-foundation Deployment UID does not match the retained record',
        };
      }
      if (optionalApi.requireZero !== false && item.spec?.replicas !== 0) {
        return {
          ok: false,
          id: 'api-foundation-replicas',
          detail: 'retained api-foundation Deployment is not at zero replicas',
        };
      }
      optionalApiSeen = true;
      continue;
    }
    if (kind === 'Deployment') {
      if (!HISTORICAL_SLOT_WORKLOADS.includes(name)) {
        return {
          ok: false,
          id: 'workload-inventory',
          detail: `unexpected workload ${name}`,
        };
      }
      if (
        labels['offscreen.dev/slot'] !== slotId ||
        labels['offscreen.dev/owner'] !== 'offscreen-dev'
      ) {
        return {
          ok: false,
          id: 'workload-inventory',
          detail: `managed-name collision ${name}`,
        };
      }
      continue;
    }
    if (kind === 'Service') {
      if (!SERVICES.includes(name)) {
        return {
          ok: false,
          id: 'workload-inventory',
          detail: `unexpected service ${name}`,
        };
      }
      if (
        labels['offscreen.dev/slot'] !== slotId ||
        labels['offscreen.dev/owner'] !== 'offscreen-dev'
      ) {
        return {
          ok: false,
          id: 'workload-inventory',
          detail: `managed-name collision ${name}`,
        };
      }
    }
  }
  if (optional && !optionalSeen) {
    return {
      ok: false,
      id: 'agent-worker-missing',
      detail: 'retained agent-worker Deployment is missing or was replaced',
    };
  }
  if (optionalApi && !optionalApiSeen) {
    return {
      ok: false,
      id: 'api-foundation-missing',
      detail: 'retained api-foundation Deployment is missing or was replaced',
    };
  }
  return { ok: true };
}

/**
 * @param {Array<{ kind?: string, metadata?: { name?: string }, spec?: { ports?: unknown[] } }>} documents
 * @param {Array<{ kind?: string, metadata?: { name?: string }, spec?: { ports?: unknown[] } }>} clusterItems
 */
export function preserveOwnedServicePorts(documents, clusterItems) {
  const live = new Map(
    clusterItems
      .filter((item) => item.kind === 'Service' && item.metadata?.name)
      .map((item) => [item.metadata.name, item]),
  );
  return documents
    .filter((document) => document.kind === 'Service')
    .map((document) => {
      const name = document.metadata?.name ?? '';
      const observed = live.get(name);
      if (!observed?.spec?.ports) return document;
      return {
        ...document,
        spec: { ...document.spec, ports: observed.spec.ports },
      };
    });
}

export function assertSlotOwnership(record, observed) {
  const sql = deriveDevSqlTenant(record?.slotId);
  if (
    !record ||
    record.namespace !== sql.appNamespace ||
    record.cluster !== DEV_CLUSTER_NAME
  ) {
    throw refusal('owner-binding', 'owner-binding failed for this slot');
  }
  if (observed?.context !== DEV_CLUSTER_NAME)
    throw refusal('context', `wrong context ${observed?.context ?? 'missing'}`);
  if (observed?.namespace !== sql.appNamespace)
    throw refusal(
      'foreign-namespace',
      `foreign-namespace ${observed?.namespace ?? 'missing'}`,
    );
  const retainedUid = record.agentWorker?.deploymentUid ?? null;
  const retainedApiUid = record.apiFoundation?.deploymentUid ?? null;
  for (const name of observed.workloads ?? []) {
    if (name === 'api-foundation') {
      if (!record.apiFoundation)
        throw refusal(
          'api-foundation-foreign',
          'api-foundation has no retained record',
        );
      if (
        retainedApiUid === null ||
        observed.apiFoundationUid !== retainedApiUid
      )
        throw refusal('api-foundation-uid', 'api-foundation UID mismatch');
      continue;
    }
    if (name === 'agent-worker' && record.agentWorker) {
      if (retainedUid === null || observed.agentWorkerUid !== retainedUid)
        throw refusal('agent-worker-uid', 'agent-worker UID mismatch');
      continue;
    }
    if (!HISTORICAL_SLOT_WORKLOADS.includes(name))
      throw refusal('unexpected-workload', name);
  }
  if (
    retainedUid !== null &&
    observed.workloads &&
    !observed.workloads.includes('agent-worker')
  ) {
    throw refusal('agent-worker-missing', 'retained agent-worker is missing');
  }
  if (
    retainedApiUid !== null &&
    observed.workloads &&
    !observed.workloads.includes('api-foundation')
  ) {
    throw refusal(
      'api-foundation-missing',
      'retained api-foundation is missing',
    );
  }
  for (const [name, uid] of Object.entries(record.resourceUids ?? {})) {
    if (observed.secretUids?.[name] && observed.secretUids[name] !== uid)
      throw refusal('secret-uid', `secret-uid mismatch ${name}`);
  }
  if (observed.secrets?.includes(sql.migrationSecret))
    throw refusal('admin-leak', `admin-leak ${sql.migrationSecret}`);
  if (!observed.schemaReady)
    throw refusal('stale-schema', `stale-schema ${sql.slotId}`);
  if (observed.cookiePrefix !== sql.slotId)
    throw refusal(
      'cookie-prefix',
      `cookie-prefix ${observed.cookiePrefix ?? 'missing'}`,
    );
  return { namespace: sql.appNamespace, postgresNamespace: DEV_CNPG_NAMESPACE };
}

if (process.argv.includes('--tilt-deployments')) {
  process.stdout.write(renderTiltDeploymentYaml());
}
