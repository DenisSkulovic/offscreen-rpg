import { spawnSync } from 'node:child_process';
import {
  existsSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import {
  devRuntimeReceiptRoot,
  evaluateDevLoadedRuntimeReadiness,
} from '../../runtime/generation.mjs';
import {
  classifyAgentWorker,
  formatAgentWorkerStatusLine,
} from './dev-agent-observation.mjs';
import {
  evaluateApiReadiness,
  formatApiFoundationStatusLine,
  loadFrozenApiManifest,
} from './dev-api-foundation-observation.mjs';
import { readSelectedApiFoundationRecord } from './dev-api-foundation-park.mjs';
import { assertSessionApiFoundationMatchesRecord } from '../domain/dev-environment-session.mjs';
import { acquireSlotOperationLock } from '../domain/dev-worktree-registry.mjs';
import { DEV_POD_RUNTIME_RECEIPT_DIR } from '../rendering/dev-slot-app-graph.mjs';
import { ACTIVE_SLOT_WORKLOADS } from '../domain/dev-slot-topology.mjs';

/** @typedef {{
 *   pid: number | null,
 *   processStartTicks?: string | null,
 *   forwardPid?: number | null,
 *   forwardStartTicks?: string | null,
 *   slotId: string,
 *   namespace: string,
 *   gamePort: number,
 *   tiltPort: number,
 *   startedAt: string,
 *   stopped?: boolean,
 *   stoppedAt?: string,
 *   parked?: boolean,
 *   checkoutPath?: string,
 * }} DevSessionRecord */

const LOOPBACK = '127.0.0.1';

const SLOT_NAMESPACE = /^offscreen-dev-[1-9][0-9]*$/;

export const LAB_RESOURCES = Object.freeze([...ACTIVE_SLOT_WORKLOADS]);

/** @typedef {{ role: string, receiptRole: string, compiledEntryPath: string }} DevRuntimeFreshnessRole */

export const DEV_RUNTIME_FRESHNESS_ROLES = Object.freeze(
  /** @type {const} */ ([
    {
      role: 'api',
      receiptRole: 'api',
      compiledEntryPath: 'apps/api/dist/src/main.js',
    },
    {
      role: 'worker',
      receiptRole: 'worker',
      compiledEntryPath: 'apps/worker/dist/main.js',
    },
  ]),
);

const FRESHNESS_ROLE_WORKLOAD = Object.freeze({
  api: 'game-api',
  worker: 'game-worker',
});

const POD_COMPILED_ENTRY = Object.freeze({
  api: '/app/apps/api/dist/src/main.js',
  worker: '/app/apps/worker/dist/main.js',
});

export const DEV_POD_RUNTIME_STATUS_SCRIPT =
  '/app/tools/dev-environments/runtime/status.mjs';

export const KIND_DEV_IMAGE_NODES = Object.freeze([
  'offscreen-dev-worker',
  'offscreen-dev-control-plane',
]);

/** @typedef {Record<string, boolean | undefined>} ReadinessMap */

/**
 * @param {string} worktree
 * @returns {string}
 */
function devSessionPath(worktree) {
  return join(resolve(worktree), '.offscreen', 'dev-session.json');
}

/**
 * @param {string} worktree
 * @returns {DevSessionRecord | null}
 */
function readDevSession(worktree) {
  const file = devSessionPath(worktree);
  if (!existsSync(file)) return null;
  try {
    const data = JSON.parse(readFileSync(file, 'utf8'));
    if (!data || typeof data !== 'object') return null;
    return data;
  } catch {
    return null;
  }
}

/**
 * @param {{
 *   slotId: string,
 *   phase: string,
 *   nextAction?: string | null,
 * }} input
 */
function formatDevOperatorSummaryLine(input) {
  const parts = [`slot ${input.slotId}`, `phase=${input.phase}`];
  if (input.nextAction) {
    parts.push(`next=${input.nextAction}`);
  }
  return parts.join(' ');
}

/**
 * Docker Hub's default registry and single-name library namespace are the
 * same image. A different registry, repository, tag or digest stays different.
 * @param {string | null | undefined} reference
 * @returns {string | null}
 */
export function canonicalDockerImageReference(reference) {
  if (!reference || typeof reference !== 'string') return null;
  let digest = null;
  const at = reference.lastIndexOf('@');
  let rest = reference;
  if (at > 0 && reference.slice(at + 1).startsWith('sha256:')) {
    digest = reference.slice(at + 1);
    rest = reference.slice(0, at);
  }
  let registry = 'docker.io';
  let name = rest;
  const firstSlash = rest.indexOf('/');
  const firstSegment = firstSlash > 0 ? rest.slice(0, firstSlash) : '';
  if (
    firstSegment.includes('.') ||
    firstSegment.includes(':') ||
    firstSegment === 'localhost'
  ) {
    registry = firstSegment;
    name = rest.slice(firstSlash + 1);
  }
  if (registry === 'docker.io' && !name.includes('/')) {
    name = `library/${name}`;
  }
  const colon = name.lastIndexOf(':');
  let tag = 'latest';
  if (colon > 0) {
    tag = name.slice(colon + 1);
    name = name.slice(0, colon);
  }
  return `${registry}/${name}:${tag}${digest ? `@${digest}` : ''}`;
}

/**
 * Digests that identify one CRI image record. `status.id` is the config id.
 * `repoDigests` are the manifest ids Kubernetes stores on a running container.
 * Callers may match either form. An OCI index digest is not included.
 * @param {string} inspectText
 * @returns {string[]}
 */
export function acceptedCriImageIds(inspectText) {
  let parsed;
  try {
    parsed = JSON.parse(inspectText);
  } catch {
    return [];
  }
  const ids = [];
  const statusId = parsed?.status?.id;
  if (typeof statusId === 'string' && /^sha256:[a-f0-9]{64}$/.test(statusId))
    ids.push(statusId);
  for (const ref of parsed?.status?.repoDigests ?? []) {
    const digest = String(ref).match(/sha256:[a-f0-9]{64}/)?.[0];
    if (digest && !ids.includes(digest)) ids.push(digest);
  }
  return ids;
}

/**
 * Image config digests accepted on each dev Kind node for one registry tag.
 * @param {string} image
 * @param {typeof spawnSync} [runCommand]
 * @returns {string[]}
 */
export function resolveDevImageConfigIds(image, runCommand = spawnSync) {
  /** @type {string[]} */
  const accepted = [];
  for (const node of KIND_DEV_IMAGE_NODES) {
    const cri = runCommand(
      'docker',
      ['exec', node, 'crictl', 'inspecti', `docker.io/library/${image}`],
      { encoding: 'utf8' },
    );
    if (cri.status !== 0) continue;
    for (const id of acceptedCriImageIds(String(cri.stdout ?? ''))) {
      if (!accepted.includes(id)) accepted.push(id);
    }
  }
  return accepted;
}

/**
 * @param {number} gamePort
 * @param {{ fetch?: typeof fetch, signalMs?: number }} [deps]
 * @returns {Promise<number | null>}
 */
export async function probeHostGameHttp(gamePort, deps = {}) {
  const fetchFn = deps.fetch ?? globalThis.fetch;
  if (typeof fetchFn !== 'function') return null;
  const timeoutMs = deps.signalMs ?? 2_000;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetchFn(`http://${LOOPBACK}:${gamePort}/sign-in`, {
      signal: controller.signal,
    });
    return response.status;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

export function assessWebDevServerReadiness(input) {
  const pod = input.pod ?? null;
  if (!pod?.ready) {
    return {
      ready: false,
      reason: 'web_pod_not_ready',
      currentGeneration: null,
    };
  }
  if (pod.namespace !== input.namespace) {
    return {
      ready: false,
      reason: 'namespace_mismatch',
      currentGeneration: null,
    };
  }
  const expectedImage = canonicalDockerImageReference(input.expectedImage);
  const runningImage = canonicalDockerImageReference(pod.image);
  const accepted =
    input.expectedConfigIds ??
    (input.expectedConfigId ? [input.expectedConfigId] : null);
  const runningConfig =
    typeof pod.imageId === 'string'
      ? ((pod.imageId.match(/sha256:[a-f0-9]{64}/) ?? [])[0] ?? null)
      : null;
  const identityMatches = Boolean(
    accepted && runningConfig && accepted.includes(runningConfig),
  );
  if (expectedImage && runningImage !== expectedImage && !identityMatches) {
    return { ready: false, reason: 'image_mismatch', currentGeneration: null };
  }
  if (accepted && !identityMatches) {
    return { ready: false, reason: 'image_mismatch', currentGeneration: null };
  }
  if (
    typeof input.httpStatus !== 'number' ||
    input.httpStatus < 200 ||
    input.httpStatus >= 300
  ) {
    return {
      ready: false,
      reason: 'http_unsuccessful',
      currentGeneration: null,
    };
  }
  // Profile-bound readiness: public /sign-in alone or a listening port is not ready.
  if (input.readyHttpStatus !== 200) {
    return {
      ready: false,
      reason: 'web_ready_unavailable',
      currentGeneration: null,
    };
  }
  return {
    ready: true,
    reason: 'dev_server_serving',
    currentGeneration: expectedImage,
  };
}

/**
 * Deployment readyReplicas for the active three-app workloads. Missing or
 * unready Deployment is not ready; absent historical Deployments are ignored.
 * @param {string} namespace
 * @param {typeof spawnSync} [spawnFn]
 */
export function collectOwnedWorkloadReadiness(namespace, spawnFn = spawnSync) {
  if (!SLOT_NAMESPACE.test(namespace)) {
    throw new Error(`refusing to read readiness in ${namespace}`);
  }
  /** @type {Record<string, boolean>} */
  const readiness = {};
  for (const name of ACTIVE_SLOT_WORKLOADS) {
    const result = spawnFn(
      'kubectl',
      [
        '--context',
        'kind-offscreen-dev',
        '-n',
        namespace,
        'get',
        'deploy',
        name,
        '--ignore-not-found',
        '-o',
        'jsonpath={.status.readyReplicas}',
      ],
      { encoding: 'utf8' },
    );
    if (result.status !== 0) {
      throw new Error(
        result.stderr || `readiness read failed for ${namespace}/${name}`,
      );
    }
    const text = String(result.stdout).trim();
    readiness[name] = text === '1';
  }
  return readiness;
}

/**
 * @param {string} displayRole
 * @param {{ ready: boolean, reason: string, currentGeneration: string | null }} status
 * @returns {string}
 */
export function formatDevFreshnessStatusLine(displayRole, status) {
  if (status.ready) {
    return `${displayRole} READY ${status.reason} ${status.currentGeneration}`;
  }
  return `${displayRole} NOT READY ${status.reason}`;
}

/**
 * @param {number} gamePort
 * @param {number} tiltPort
 */
export function buildReadyUrls(gamePort, tiltPort) {
  return {
    game: `http://${LOOPBACK}:${gamePort}/`,
    tilt: `http://${LOOPBACK}:${tiltPort}/`,
  };
}

/**
 * @param {{ status?: number | null, stdout?: string, stderr?: string }} execResult
 */
export function parseRemoteRuntimeObservation(execResult) {
  if (execResult.status !== 0 || !String(execResult.stdout ?? '').trim()) {
    return { ok: false, reason: 'remote_unreadable' };
  }
  try {
    const parsed = JSON.parse(String(execResult.stdout).trim());
    if (!parsed || typeof parsed !== 'object') {
      return { ok: false, reason: 'remote_unreadable' };
    }
    return parsed;
  } catch {
    return { ok: false, reason: 'remote_unreadable' };
  }
}

/**
 * @param {Record<string, unknown>} observation
 */
function writeEphemeralReceiptRoot(observation) {
  const desired = /** @type {Record<string, unknown>} */ (observation.desired);
  const loaded = /** @type {Record<string, unknown>} */ (observation.loaded);
  const root = mkdtempSync(join(tmpdir(), 'offscreen-remote-rcpt-'));
  writeFileSync(
    join(root, `${String(desired.role)}.desired.json`),
    `${JSON.stringify(desired)}\n`,
    'utf8',
  );
  writeFileSync(
    join(root, `${String(loaded.role)}.loaded.json`),
    `${JSON.stringify(loaded)}\n`,
    'utf8',
  );
  return root;
}

/**
 * @param {DevRuntimeFreshnessRole} roleSpec
 * @param {Record<string, unknown> | null | undefined} observation
 * @param {typeof evaluateDevLoadedRuntimeReadiness} evaluate
 * @param {string | null} [expectedEnvironmentId]
 */
export function readinessFromRemoteObservation(
  roleSpec,
  observation,
  evaluate,
  expectedEnvironmentId = null,
) {
  if (!observation?.ok) {
    return {
      ready: false,
      reason:
        typeof observation?.reason === 'string'
          ? observation.reason
          : 'remote_unreadable',
      currentGeneration: null,
    };
  }
  if (observation.legacyReceipt === true) {
    return {
      ready: false,
      reason: 'restart_required',
      currentGeneration: null,
    };
  }
  if (observation.concurrentUpdate === true) {
    return {
      ready: false,
      reason: 'concurrent_compile',
      currentGeneration: null,
    };
  }
  if (observation.pidAlive === false) {
    return {
      ready: false,
      reason: 'dead_loaded_process',
      currentGeneration: null,
    };
  }
  if (typeof observation.diskIdentity !== 'string') {
    return {
      ready: false,
      reason: 'missing_disk_identity',
      currentGeneration: null,
    };
  }
  const ephemeralRoot = writeEphemeralReceiptRoot(observation);
  try {
    return evaluate({
      role: roleSpec.receiptRole,
      compiledEntryPath: roleSpec.compiledEntryPath,
      cwd: '/',
      receiptRoot: ephemeralRoot,
      environmentId:
        expectedEnvironmentId ??
        (typeof observation.environmentId === 'string'
          ? observation.environmentId
          : null),
      diskIdentity: observation.diskIdentity,
      requireRemoteDiskIdentity: true,
    });
  } finally {
    rmSync(ephemeralRoot, { recursive: true, force: true });
  }
}

const EXACT_POD_NAME = /^[a-z0-9]([-a-z0-9.]{0,251}[a-z0-9])?$/;
const EXACT_CONTAINER_NAME = /^[a-z0-9]([-a-z0-9]{0,61}[a-z0-9])?$/;

/**
 * @param {unknown} pair
 * @returns {pair is { name: string, container: string }}
 */
function isExactPodPair(pair) {
  const p = /** @type {Record<string, unknown> | null} */ (pair);
  return (
    !!p &&
    typeof p === 'object' &&
    typeof p.name === 'string' &&
    EXACT_POD_NAME.test(p.name) &&
    typeof p.container === 'string' &&
    EXACT_CONTAINER_NAME.test(p.container)
  );
}

/**
 * One kubectl exec per role runs the pod status helper; no host receipt cache.
 * @param {{
 *   namespace: string,
 *   roles: readonly DevRuntimeFreshnessRole[],
 *   environmentId?: string,
 *   receiptDir?: string,
 *   context?: string,
 *   pods?: Record<string, { name: string, container: string }>,
 *   run: (args: string[]) => { status?: number | null, stdout?: string, stderr?: string },
 * }} input
 */
export function observeSelectedSlotRuntimeRoles(input) {
  const context = input.context ?? 'kind-offscreen-dev';
  const receiptDir = input.receiptDir ?? DEV_POD_RUNTIME_RECEIPT_DIR;
  /** @type {Record<string, ReturnType<typeof parseRemoteRuntimeObservation>>} */
  const observations = {};
  for (const roleSpec of input.roles) {
    let target = `deploy/game-${roleSpec.role}`;
    /** @type {string[]} */
    let containerArgs = [];
    if (input.pods) {
      // Exact Pod/container pair only; never fall back to a Deployment pick.
      const pair = input.pods[roleSpec.role];
      if (!isExactPodPair(pair)) {
        observations[roleSpec.role] = {
          ok: false,
          reason: 'exact_pod_required',
        };
        continue;
      }
      target = `pod/${pair.name}`;
      containerArgs = ['-c', pair.container];
    }
    const podEntry = POD_COMPILED_ENTRY[roleSpec.role];
    const args = [
      '--context',
      context,
      '-n',
      input.namespace,
      'exec',
      target,
      ...containerArgs,
      '--',
      'node',
      DEV_POD_RUNTIME_STATUS_SCRIPT,
      '--receipt-role',
      roleSpec.receiptRole,
      '--compiled-entry',
      podEntry,
      '--receipt-dir',
      receiptDir,
    ];
    if (input.environmentId) {
      args.push('--environment-id', input.environmentId);
    }
    observations[roleSpec.role] = parseRemoteRuntimeObservation(
      input.run(args),
    );
  }
  return observations;
}

/**
 * Read the selected slot's game-web pod image and one HTTP status from inside
 * the cluster. A missing pod or a failed request stays unsuccessful.
 * @param {{ namespace: string, run?: Function, httpStatus?: number | null,
 *   readyHttpStatus?: number | null, expectedConfigId?: string,
 *   expectedConfigIds?: string[], resolveImageIds?: (image: string) => string[],
 *   pod?: { name: string, container: string } }} input
 */
export function collectWebDevServerReadiness(input) {
  const run =
    input.run ?? ((args) => spawnSync('kubectl', args, { encoding: 'utf8' }));
  // Optional exact Pod/container pair (D08 serving observation). Absent keeps
  // the Deployment-selected behaviour; a malformed pair is never ready.
  const exact = input.pod ?? null;
  if (exact !== null && !isExactPodPair(exact)) {
    return {
      namespace: input.namespace,
      expectedImage: null,
      expectedConfigIds: null,
      pod: null,
      httpStatus: null,
      readyHttpStatus: null,
    };
  }
  const execTarget = exact
    ? ['exec', `pod/${exact.name}`, '-c', exact.container, '--']
    : ['exec', 'deploy/game-web', '--'];
  const pod = exact
    ? run([
        '--context',
        'kind-offscreen-dev',
        '--request-timeout=5s',
        '-n',
        input.namespace,
        'get',
        'pod',
        exact.name,
        '-o',
        `jsonpath={.metadata.namespace}{" "}{.status.containerStatuses[?(@.name=="${exact.container}")].ready}{" "}{.status.containerStatuses[?(@.name=="${exact.container}")].image}{" "}{.status.containerStatuses[?(@.name=="${exact.container}")].imageID}`,
      ])
    : run([
        '--context',
        'kind-offscreen-dev',
        '-n',
        input.namespace,
        'get',
        'pod',
        '-l',
        'app=game-web',
        '-o',
        'jsonpath={.items[0].metadata.namespace}{" "}{.items[0].status.containerStatuses[0].ready}{" "}{.items[0].status.containerStatuses[0].image}{" "}{.items[0].status.containerStatuses[0].imageID}',
      ]);
  const [namespace, ready, image, imageId] = String(pod.stdout ?? '')
    .trim()
    .split(/\s+/);
  let httpStatus = input.httpStatus ?? null;
  if (httpStatus === null && pod.status === 0 && ready === 'true') {
    const http = run([
      '--context',
      'kind-offscreen-dev',
      '-n',
      input.namespace,
      ...execTarget,
      'node',
      '-e',
      'fetch("http://127.0.0.1:3000/sign-in").then((r)=>process.stdout.write(String(r.status))).catch(()=>process.exit(1))',
    ]);
    httpStatus = http.status === 0 ? Number(String(http.stdout).trim()) : null;
  }
  let readyHttpStatus = input.readyHttpStatus ?? null;
  if (readyHttpStatus === null && pod.status === 0 && ready === 'true') {
    const readyProbe = run([
      '--context',
      'kind-offscreen-dev',
      '-n',
      input.namespace,
      ...execTarget,
      'node',
      '-e',
      'fetch("http://127.0.0.1:3000/healthz/ready").then((r)=>process.stdout.write(String(r.status))).catch(()=>process.exit(1))',
    ]);
    readyHttpStatus =
      readyProbe.status === 0 ? Number(String(readyProbe.stdout).trim()) : null;
  }
  const expected = run([
    '--context',
    'kind-offscreen-dev',
    '-n',
    input.namespace,
    'get',
    'deploy',
    'game-web',
    '-o',
    'jsonpath={.spec.template.spec.containers[0].image}',
  ]);
  const expectedImage =
    expected.status === 0 ? String(expected.stdout).trim() : null;
  const expectedConfigIds = [...(input.expectedConfigIds ?? [])];
  if (input.expectedConfigId) expectedConfigIds.push(input.expectedConfigId);
  if (
    expectedConfigIds.length === 0 &&
    expectedImage &&
    input.resolveImageIds
  ) {
    expectedConfigIds.push(
      ...input.resolveImageIds(expectedImage).filter(Boolean),
    );
  }
  return {
    namespace: input.namespace,
    expectedImage,
    expectedConfigIds: expectedConfigIds.length > 0 ? expectedConfigIds : null,
    pod:
      pod.status === 0 && namespace
        ? {
            ready: ready === 'true',
            namespace,
            image: image || null,
            imageId: imageId || null,
          }
        : null,
    httpStatus: Number.isFinite(httpStatus) ? httpStatus : null,
    readyHttpStatus: Number.isFinite(readyHttpStatus) ? readyHttpStatus : null,
  };
}

/**
 * One probe for deployment readiness, pod image, remote v2 generations and web
 * HTTP. Host cached receipts are not used when observing the selected slot.
 * @param {{
 *   namespace: string,
 *   environmentId?: string | null,
 *   roles?: readonly DevRuntimeFreshnessRole[],
 *   useRemoteObservations?: boolean,
 *   observeDeployments?: boolean,
 *   deploymentReadiness?: Record<string, boolean>,
 *   requireHostHttp?: boolean,
 *   gamePort?: number,
 *   hostHttpStatus?: number | null,
 *   cwd?: string,
 *   receiptRoot?: string | null,
 *   diskIdentities?: Record<string, string | undefined>,
 *   roleObservations?: Record<string, ReturnType<typeof parseRemoteRuntimeObservation>> | null,
 *   webReadiness?: Parameters<typeof assessWebDevServerReadiness>[0],
 *   run?: (args: string[]) => { status?: number | null, stdout?: string, stderr?: string },
 *   spawnFn?: typeof spawnSync,
 *   resolveImageIds?: (image: string) => string[],
 *   evaluateDevLoadedRuntimeReadiness?: typeof evaluateDevLoadedRuntimeReadiness,
 *   assessWebDevServerReadiness?: typeof assessWebDevServerReadiness,
 *   readinessFromRemoteObservation?: typeof readinessFromRemoteObservation,
 *   fetch?: typeof fetch,
 * }} input
 */
function classifyOptionalAgentWorker(agentWorker, namespace, resolveImageIds) {
  if (!agentWorker) return null;
  if (agentWorker.unowned === true) {
    // Deployment present without a durable record: never healthy.
    return {
      state: 'unowned',
      required: false,
      ok: false,
      reasons: ['deployment-without-record'],
    };
  }
  return classifyAgentWorker({
    ...agentWorker,
    namespace,
    resolveImageIds: agentWorker.resolveImageIds ?? resolveImageIds,
  });
}

/**
 * Selected API-foundation status input (read-only). Null (default view) only
 * when there is no durable API record and no API Deployment. A Deployment without
 * a record is `{unowned:true}`. Journal continuity is read through the already
 * held slot handle (`slotLock`) or a try-only acquire of the existing slot lock
 * released in finally; busy/unreadable is unknown, never corruption.
 */
export function collectApiFoundationStatusInput(input) {
  const { owner, registryRoot, run } = input;
  const read = input.readRecord ?? readSelectedApiFoundationRecord;
  let record;
  try {
    record = read(registryRoot, owner);
  } catch {
    return { runtime: { state: 'mismatch', required: false, ok: false, reasons: ['record-invalid'] }, continuity: null, required: false, ready: false, ok: false, reasons: ['record-invalid'] };
  }
  if (record === null || record === undefined) {
    try {
      const r = run(['--context', 'kind-offscreen-dev', '-n', owner.namespace, 'get', 'deployments', '-o', 'json']);
      if (r?.status !== 0) return null;
      const items = JSON.parse(String(r.stdout ?? '')).items ?? [];
      return items.some((d) => d?.metadata?.name === 'api-foundation') ? { unowned: true } : null;
    } catch {
      return null;
    }
  }
  let sessionApi;
  try {
    sessionApi =
      assertSessionApiFoundationMatchesRecord(input.session ?? null, { slotId: owner.slotId, apiFoundation: record }) ?? undefined;
  } catch {
    sessionApi = undefined;
  }
  const manifest = (input.loadManifest ?? loadFrozenApiManifest)({ registryRoot, slotId: owner.slotId, record });
  let lock = input.slotLock ?? null;
  let acquired = null;
  if (!lock) {
    try {
      acquired = (input.acquireSlotLock ?? acquireSlotOperationLock)({
        registryRoot,
        slotId: owner.slotId,
        lockTimeoutMs: 0,
        tryOnly: true,
      });
      lock = acquired;
    } catch {
      lock = null;
    }
  }
  try {
    const verifyJournal = input.verifyJournal;
    return evaluateApiReadiness({
      record,
      namespace: owner.namespace,
      run,
      session: sessionApi,
      manifest,
      ...(input.verifyImage ? { verifyImage: input.verifyImage } : {}),
      ownership: input.ownership,
      slotId: owner.slotId,
      continuityDeps: {
        registryRoot,
        slotLock: lock,
        ...(lock
          ? verifyJournal
            ? { verifyJournal }
            : {}
          : {
              // No slot handle: busy/unreadable, never journal corruption.
              verifyJournal: () => {
                throw Object.assign(new Error('slot lock busy'), { id: 'api-journal-busy' });
              },
            }),
      },
    });
  } finally {
    if (acquired) acquired.release();
  }
}

function classifyOptionalApi(apiFoundation) {
  if (!apiFoundation) return null;
  if (apiFoundation.unowned === true) {
    return { state: 'unowned', required: false, ok: false, reasons: ['deployment-without-record'] };
  }
  return apiFoundation;
}

export function collectSelectedSlotReadiness(input) {
  const roles = input.roles ?? DEV_RUNTIME_FRESHNESS_ROLES;
  const evaluate =
    input.evaluateDevLoadedRuntimeReadiness ??
    evaluateDevLoadedRuntimeReadiness;
  const assessWeb =
    input.assessWebDevServerReadiness ?? assessWebDevServerReadiness;
  const remoteReadiness =
    input.readinessFromRemoteObservation ?? readinessFromRemoteObservation;
  const useRemoteObservations = input.useRemoteObservations === true;
  const observeDeployments =
    input.observeDeployments === undefined
      ? useRemoteObservations
      : input.observeDeployments;
  const run =
    input.run ?? ((args) => spawnSync('kubectl', args, { encoding: 'utf8' }));
  const spawnFn = input.spawnFn ?? spawnSync;
  const resolveImageIds =
    input.resolveImageIds ??
    ((image) => resolveDevImageConfigIds(image, spawnFn));
  let deploymentReadiness = input.deploymentReadiness;
  if (deploymentReadiness === undefined) {
    if (observeDeployments && input.namespace) {
      try {
        deploymentReadiness = collectOwnedWorkloadReadiness(
          input.namespace,
          spawnFn,
        );
      } catch {
        deploymentReadiness = Object.fromEntries(
          LAB_RESOURCES.map((name) => [name, false]),
        );
      }
    } else {
      deploymentReadiness = Object.fromEntries(
        LAB_RESOURCES.map((name) => [name, true]),
      );
    }
  }

  let roleObservations = input.roleObservations ?? null;
  if (useRemoteObservations && !roleObservations) {
    roleObservations = observeSelectedSlotRuntimeRoles({
      namespace: input.namespace,
      roles,
      environmentId: input.environmentId ?? undefined,
      run,
    });
  }

  const webInput =
    input.webReadiness ??
    (useRemoteObservations
      ? collectWebDevServerReadiness({
          namespace: input.namespace,
          run,
          resolveImageIds,
        })
      : {
          namespace: input.namespace,
          expectedImage: null,
          pod: null,
          httpStatus: null,
        });

  /** @type {Record<string, ReturnType<typeof evaluateDevLoadedRuntimeReadiness>>} */
  const roleStatuses = {};
  for (const roleSpec of roles) {
    roleStatuses[roleSpec.role] = useRemoteObservations
      ? remoteReadiness(
          roleSpec,
          roleObservations?.[roleSpec.role],
          evaluate,
          input.environmentId ?? null,
        )
      : evaluate({
          role: roleSpec.receiptRole,
          compiledEntryPath: roleSpec.compiledEntryPath,
          cwd: input.cwd ?? '/',
          receiptRoot:
            input.receiptRoot ?? devRuntimeReceiptRoot(input.cwd ?? '/'),
          environmentId: input.environmentId ?? null,
          diskIdentity: input.diskIdentities?.[roleSpec.role],
        });
  }

  const webStatus = assessWeb(webInput);
  /** @type {ReadinessMap} */
  const readiness = {};
  for (const roleSpec of roles) {
    const deploy = FRESHNESS_ROLE_WORKLOAD[roleSpec.role];
    if (!deploy) continue;
    readiness[deploy] =
      deploymentReadiness[deploy] === true &&
      roleStatuses[roleSpec.role]?.ready === true;
  }
  readiness['game-web'] =
    deploymentReadiness['game-web'] === true && webStatus.ready === true;

  // Optional role: classified separately; absent input leaves the snapshot as before.
  const agentWorker = classifyOptionalAgentWorker(
    input.agentWorker,
    input.namespace,
    resolveImageIds,
  );
  const apiFoundation = classifyOptionalApi(input.apiFoundation);
  return {
    deploymentReadiness,
    roleObservations,
    roleStatuses,
    webInput,
    webStatus,
    readiness,
    hostHttpStatus: input.hostHttpStatus ?? null,
    ...(agentWorker ? { agentWorker } : {}),
    ...(apiFoundation ? { apiFoundation } : {}),
    runtimeReady:
      LAB_RESOURCES.every((name) => readiness[name] === true) &&
      (agentWorker ? agentWorker.ok : true) &&
      (apiFoundation ? apiFoundation.ok : true),
  };
}

/**
 * Apply the post-forward host HTTP check without re-running cluster probes.
 * @param {ReturnType<typeof collectSelectedSlotReadiness>} snapshot
 * @param {{
 *   gamePort: number,
 *   hostHttpStatus?: number | null,
 *   fetch?: typeof fetch,
 *   signalMs?: number,
 * }} input
 */
export async function applySelectedSlotHostReadiness(snapshot, input) {
  const readiness = { ...snapshot.readiness };
  let hostHttpStatus = input.hostHttpStatus ?? null;
  if (hostHttpStatus === null) {
    hostHttpStatus = await probeHostGameHttp(input.gamePort, input);
  }
  if (!(
    typeof hostHttpStatus === 'number' &&
    hostHttpStatus >= 200 &&
    hostHttpStatus < 300
  )) {
    readiness['game-web'] = false;
  }
  return {
    ...snapshot,
    readiness,
    hostHttpStatus,
    runtimeReady:
      LAB_RESOURCES.every((name) => readiness[name] === true) &&
      (snapshot.agentWorker ? snapshot.agentWorker.ok : true) &&
      (snapshot.apiFoundation ? snapshot.apiFoundation.ok : true),
  };
}

/**
 * @typedef {{
 *   log?: (line: string) => void,
 *   roles?: readonly DevRuntimeFreshnessRole[],
 *   evaluateDevLoadedRuntimeReadiness?: typeof evaluateDevLoadedRuntimeReadiness,
 * }} PrintDevStatusDeps */

/**
 * @param {string} worktree
 * @param {PrintDevStatusDeps & Record<string, unknown>} [deps]
 * @returns {number}
 */
export function printDevStatus(worktree, deps = {}) {
  const log = deps.log ?? ((line) => console.log(line));
  const roles = deps.roles ?? DEV_RUNTIME_FRESHNESS_ROLES;
  const evaluate =
    deps.evaluateDevLoadedRuntimeReadiness ?? evaluateDevLoadedRuntimeReadiness;
  const session = deps.session ?? readDevSession(worktree);
  // Retained optional-worker custody stays visible on every early exit.
  const logAgentOnly = () => {
    const namespace = deps.namespace ?? session?.namespace;
    if (!deps.agentWorker || !namespace) return;
    const c = classifyOptionalAgentWorker(
      deps.agentWorker,
      namespace,
      deps.resolveImageIds ?? resolveDevImageConfigIds,
    );
    if (c) log(formatAgentWorkerStatusLine(c));
    const a = classifyOptionalApi(deps.apiFoundation);
    if (a) log(formatApiFoundationStatusLine(a.runtime ? a : { ...a, reasons: a.reasons ?? [] }));
  };
  if (!session) {
    logAgentOnly();
    return 2;
  }
  if (session.parked === true) {
    log(
      formatDevOperatorSummaryLine({
        slotId: session.slotId,
        phase: 'parked',
        nextAction: null,
      }),
    );
    logAgentOnly();
    return 2;
  }
  if (
    session.checkoutPath &&
    resolve(String(session.checkoutPath)) !== resolve(worktree)
  ) {
    log(
      formatDevOperatorSummaryLine({
        slotId: session.slotId,
        phase: 'checkout_mismatch',
        nextAction: 'stop',
      }),
    );
    logAgentOnly();
    return 2;
  }
  log(
    formatDevOperatorSummaryLine({
      slotId: session.slotId,
      phase: 'status',
      nextAction: null,
    }),
  );
  const rows = [
    ['pid', session.pid ?? 'stopped'],
    ['namespace', session.namespace],
    ['gameUrl', `http://${LOOPBACK}:${session.gamePort}/`],
    ['tiltPort', session.tiltPort],
    ['startedAt', session.startedAt],
  ];
  for (const [key, value] of rows) {
    log(`${key}: ${value}`);
  }

  const cwd = resolve(worktree);
  if (deps.imageReadiness && deps.imageReadiness.applicationReady !== true) {
    log('runtime NOT READY image_loading');
    return 2;
  }
  const useRemoteObservations =
    deps.pullSlotReceipts === true && Boolean(session.namespace);
  const receiptRoot = useRemoteObservations
    ? null
    : (deps.receiptRoot ??
      (session.slotId
        ? join(cwd, '.offscreen-dev-runtime', String(session.slotId))
        : join(cwd, '.offscreen-dev-runtime')));
  const diskIdentities = deps.diskIdentities ?? {};
  const execKubectl =
    deps.execKubectl ??
    ((args) => spawnSync('kubectl', args, { encoding: 'utf8' }));
  /** @type {ReturnType<typeof collectSelectedSlotReadiness> | null} */
  let snapshot = null;
  if (session.namespace) {
    const observeDeployments =
      deps.observeDeployments === true ||
      (deps.observeDeployments !== false &&
        useRemoteObservations &&
        deps.roleObservations == null &&
        deps.selectedSlotReadiness == null);
    snapshot =
      deps.selectedSlotReadiness ??
      collectSelectedSlotReadiness({
        namespace: session.namespace,
        environmentId: session.slotId ?? null,
        roles,
        useRemoteObservations,
        observeDeployments,
        cwd,
        receiptRoot: receiptRoot ?? devRuntimeReceiptRoot(cwd),
        diskIdentities,
        roleObservations: deps.roleObservations ?? null,
        webReadiness: deps.webReadiness,
        run: execKubectl,
        spawnFn: deps.spawnFn ?? execKubectl,
        resolveImageIds: deps.resolveImageIds ?? resolveDevImageConfigIds,
        evaluateDevLoadedRuntimeReadiness: evaluate,
        assessWebDevServerReadiness: deps.assessWebDevServerReadiness,
        readinessFromRemoteObservation: deps.readinessFromRemoteObservation,
        agentWorker: deps.agentWorker,
        apiFoundation: deps.apiFoundation,
      });
    log(formatDevFreshnessStatusLine('web', snapshot.webStatus));
    for (const roleSpec of roles) {
      const workload = FRESHNESS_ROLE_WORKLOAD[roleSpec.role];
      const deployReady =
        workload === undefined
          ? true
          : snapshot.deploymentReadiness[workload] === true;
      const comp = snapshot.roleStatuses[roleSpec.role];
      const combinedReady =
        workload === undefined
          ? comp?.ready === true
          : snapshot.readiness[workload] === true;
      const reason =
        !deployReady && comp?.ready !== true
          ? (comp?.reason ?? 'deployment_not_ready')
          : !deployReady
            ? 'deployment_not_ready'
            : (comp?.reason ?? 'unknown');
      const line = formatDevFreshnessStatusLine(roleSpec.role, {
        ready: combinedReady,
        reason,
        currentGeneration: comp?.currentGeneration ?? null,
      });
      log(line);
    }
    if (snapshot.agentWorker) {
      log(formatAgentWorkerStatusLine(snapshot.agentWorker));
    }
    if (snapshot.apiFoundation) {
      const a = snapshot.apiFoundation;
      log(formatApiFoundationStatusLine(a.runtime ? a : { ...a, reasons: a.reasons ?? [] }));
    }
  }

  if (snapshot !== null) {
    return snapshot.runtimeReady === true ? 0 : 2;
  }
  return 2;
}
