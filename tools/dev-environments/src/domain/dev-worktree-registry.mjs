import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import {
  closeSync,
  copyFileSync,
  existsSync,
  fsyncSync,
  mkdirSync,
  openSync,
  readFileSync,
  realpathSync,
  renameSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs';
import { homedir } from 'node:os';
import { dirname, isAbsolute, join, resolve } from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import {
  AgentWorkerError,
  assertAgentWorkerTransition,
  validateAgentWorkerRecord,
} from './dev-agent-worker.mjs';
import {
  ApiFoundationError,
  assertApiFoundationTransition,
  assertApiFoundationWorkerCompatible,
  validateApiFoundationRecord,
} from './dev-api-foundation.mjs';

export const REGISTRY_VERSION = 1;
export const REGISTRY_VERSION_V2 = 2;
export const DEV_CLUSTER_NAME = 'kind-offscreen-dev';
export const REGISTRY_V1_BACKUP = 'owners.json.v1-backup';
export const REGISTRY_CUTOVER_RECEIPT = 'owners.json.v2-cutover.json';
export const REGISTRY_FILENAME = 'owners.json';
/** @deprecated Legacy unlink lock file; must be absent before the kernel flock lock is used. */
export const LOCK_FILENAME = 'owners.lock';
export const FLOCK_LOCK_FILENAME = 'owners.lock.flock';

/** @typedef {{
 *   slotId: string,
 *   worktreePath: string | null,
 *   cluster: string,
 *   namespace: string,
 *   ports: { game: number, control: number, tilt: number, spare: number },
 *   processIdentity: { pid: number, startTimeJiffies: number } | null,
 *   resourceUids: Record<string, string>,
 *   lease: { pid: number, startTimeJiffies: number, acquiredAt: string } | null,
 * }} DevWorktreeOwnerRecord */

/** @typedef {{
 *   version: number,
 *   nextSequence: number,
 *   ownersByWorktree: Record<string, DevWorktreeOwnerRecord>,
 * }} DevWorktreeRegistrySnapshot */

/** @typedef {{
 *   version: 2,
 *   nextSequence: number,
 *   environmentsById: Record<string, DevWorktreeOwnerRecord>,
 *   defaultEnvironmentByCheckout: Record<string, string>,
 * }} DevEnvironmentRegistryV2 */

const DNS_LABEL = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/;

/**
 * @param {number} sequence
 * @returns {string}
 */
export function encodeDnsSafeSlotId(sequence) {
  if (!Number.isInteger(sequence) || sequence < 1) {
    throw new Error(`Invalid slot sequence: ${sequence}`);
  }
  const id = `dev-${sequence}`;
  if (!isDnsSafeSlotId(id)) {
    throw new Error(`Encoded slot id is not DNS-safe: ${id}`);
  }
  return id;
}

/**
 * @param {string} slotId
 * @returns {boolean}
 */
export function isDnsSafeSlotId(slotId) {
  return typeof slotId === 'string' && DNS_LABEL.test(slotId);
}

/**
 * @param {string} slotId
 * @returns {string}
 */
export function deriveDevNamespace(slotId) {
  return `offscreen-${slotId}`;
}

/**
 * @param {DevWorktreeRegistrySnapshot | null | undefined} snapshot
 * @returns {DevWorktreeRegistrySnapshot}
 */
export function emptyRegistry(snapshot) {
  if (snapshot && typeof snapshot === 'object') {
    return {
      version: REGISTRY_VERSION,
      nextSequence: Number.isInteger(snapshot.nextSequence)
        ? snapshot.nextSequence
        : 1,
      ownersByWorktree: { ...(snapshot.ownersByWorktree ?? {}) },
    };
  }
  return { version: REGISTRY_VERSION, nextSequence: 1, ownersByWorktree: {} };
}

/**
 * @param {string} registryRoot
 * @returns {string}
 */
export function registryFilePath(registryRoot) {
  return join(registryRoot, REGISTRY_FILENAME);
}

/**
 * @param {string} registryRoot
 * @returns {string}
 */
export function lockFilePath(registryRoot) {
  return join(registryRoot, LOCK_FILENAME);
}

/**
 * Persistent kernel flock lock file (util-linux `flock` on an inherited fd).
 * All dev CLI worktrees must ship this scheme before switching; concurrent old/new CLIs are unsupported.
 *
 * @param {string} registryRoot
 * @returns {string}
 */
export function flockLockFilePath(registryRoot) {
  return join(registryRoot, FLOCK_LOCK_FILENAME);
}

/**
 * Per-slot dev start/stop operation lock (kernel flock), separate from registry mutation.
 *
 * @param {string} registryRoot
 * @param {string} slotId
 * @returns {string}
 */
export function slotOperationLockFilePath(registryRoot, slotId) {
  return join(resolve(registryRoot), 'operations', `${slotId}.lock`);
}

function assertKernelFlockReady() {
  const flockProbe = spawnSync('flock', ['--version'], { encoding: 'utf8' });
  if (flockProbe.error || flockProbe.status !== 0) {
    throw refusal(
      'flock-unavailable',
      'The util-linux flock command is required for dev worktree registry locking.',
    );
  }
}

/**
 * @template T
 * @param {string} lockPath
 * @param {number} waitSeconds
 * @param {() => T} fn
 * @returns {T}
 */
function withExclusiveFlockLockFile(lockPath, waitSeconds, fn) {
  mkdirSync(dirname(lockPath), { recursive: true });
  const fd = openSync(lockPath, 'a+');
  try {
    const acquired = spawnSync(
      'flock',
      ['-w', String(waitSeconds), '-x', '3'],
      {
        stdio: ['ignore', 'ignore', 'pipe', fd],
        timeout: waitSeconds > 0 ? waitSeconds * 1_000 + 1_000 : 2_000,
      },
    );
    if (acquired.error) {
      throw acquired.error;
    }
    if (acquired.status !== 0) {
      throw refusal(
        'flock-exclusive-timeout',
        `Timed out waiting for lock: ${lockPath}`,
      );
    }
    return fn();
  } finally {
    closeSync(fd);
  }
}

/**
 * Hold an exclusive slot operation lock until {@link release} is called.
 * Caller must call release in a finally path (including injected errors).
 *
 * @param {{
 *   registryRoot: string,
 *   slotId: string,
 *   lockTimeoutMs?: number,
 *   tryOnly?: boolean,
 * }} options
 * @returns {{ slotId: string, registryRoot: string, isHeld: () => boolean, release: () => void }}
 */
export function acquireSlotOperationLock(options) {
  assertKernelFlockReady();
  const lockTimeoutMs = options.lockTimeoutMs ?? 5_000;
  const waitSeconds = options.tryOnly
    ? 0
    : Math.max(1, Math.ceil(lockTimeoutMs / 1000));
  const lockPath = slotOperationLockFilePath(
    options.registryRoot,
    options.slotId,
  );
  mkdirSync(dirname(lockPath), { recursive: true });
  const fd = openSync(lockPath, 'a+');
  const acquired = spawnSync('flock', ['-w', String(waitSeconds), '-x', '3'], {
    stdio: ['ignore', 'ignore', 'pipe', fd],
    timeout: waitSeconds > 0 ? waitSeconds * 1_000 + 1_000 : 2_000,
  });
  if (acquired.error) {
    closeSync(fd);
    throw acquired.error;
  }
  if (acquired.status !== 0) {
    closeSync(fd);
    throw refusal(
      'slot-operation-busy',
      `${options.slotId} has a dev start or stop in progress. Wait for it to finish, then retry.`,
    );
  }
  let released = false;
  return {
    slotId: options.slotId,
    registryRoot: resolve(options.registryRoot),
    isHeld() {
      return !released;
    },
    release() {
      if (!released) {
        released = true;
        closeSync(fd);
      }
    },
  };
}

/**
 * @param {{
 *   registryRoot: string,
 *   slotId: string,
 *   lockTimeoutMs?: number,
 *   tryOnly?: boolean,
 * }} options
 * @param {() => void} fn
 */
export function withSlotOperationLock(options, fn) {
  const handle = acquireSlotOperationLock(options);
  try {
    return fn();
  } finally {
    handle.release();
  }
}

/**
 * @param {string} registryRoot
 * @returns {DevWorktreeRegistrySnapshot}
 */
/**
 * @param {string} registryRoot
 * @returns {unknown}
 */
export function readRegistryJson(registryRoot) {
  const file = registryFilePath(registryRoot);
  if (!existsSync(file)) return null;
  try {
    return JSON.parse(readFileSync(file, 'utf8'));
  } catch {
    throw refusal(
      'registry-corrupt',
      `Dev worktree registry is unreadable: ${file}`,
    );
  }
}

export function readRegistry(registryRoot) {
  const parsed = readRegistryJson(registryRoot);
  if (parsed === null) return emptyRegistry();
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw refusal(
      'registry-corrupt',
      'Dev worktree registry is not an object.',
    );
  }
  const version = /** @type {{ version?: unknown }} */ (parsed).version;
  if (version === REGISTRY_VERSION_V2) {
    throw refusal(
      'registry-version',
      'Registry v2 cannot be read by the v1 owner API.',
    );
  }
  if (version !== REGISTRY_VERSION) {
    throw refusal(
      'registry-version',
      `Unsupported registry version: ${String(version)}`,
    );
  }
  return emptyRegistry(/** @type {DevWorktreeRegistrySnapshot} */ (parsed));
}

/**
 * @param {string} registryRoot
 * @returns {DevEnvironmentRegistryV2}
 */
export function readRegistryV2(registryRoot) {
  const parsed = readRegistryJson(registryRoot);
  if (parsed === null) {
    return {
      version: REGISTRY_VERSION_V2,
      nextSequence: 1,
      environmentsById: {},
      defaultEnvironmentByCheckout: {},
    };
  }
  return validateRegistryV2(parsed);
}

/**
 * @param {string} registryRoot
 * @param {DevWorktreeRegistrySnapshot | DevEnvironmentRegistryV2} snapshot
 */
export function writeRegistry(registryRoot, snapshot) {
  mkdirSync(registryRoot, { recursive: true });
  const file = registryFilePath(registryRoot);
  const tmp = `${file}.tmp-${process.pid}`;
  const payload = `${JSON.stringify(snapshot)}\n`;
  if (/** @type {any} */ (snapshot).version !== REGISTRY_VERSION_V2) {
    writeFileSync(tmp, payload, 'utf8');
    renameSync(tmp, file);
    return;
  }
  // Durable v2 publication: write+fsync temp, close, rename, fsync directory.
  // Every failure propagates; success is never returned before all steps.
  let renamed = false;
  try {
    const fd = openSync(tmp, 'w', 0o600);
    try {
      writeFileSync(fd, payload, 'utf8');
      fsyncSync(fd);
    } finally {
      closeSync(fd);
    }
    renameSync(tmp, file);
    renamed = true;
  } finally {
    if (!renamed) {
      try {
        unlinkSync(tmp);
      } catch {
        // best-effort temp cleanup; the original failure propagates
      }
    }
  }
  const dirFd = openSync(registryRoot, 'r');
  try {
    fsyncSync(dirFd);
  } finally {
    closeSync(dirFd);
  }
}

/**
 * @param {string} id
 * @param {string} message
 * @returns {Error & { id: string }}
 */
export function refusal(id, message) {
  const err = new Error(message);
  // @ts-expect-error branded refusal
  err.id = id;
  // @ts-expect-error branded refusal
  err.refusal = true;
  return err;
}

/**
 * @param {unknown} error
 * @returns {boolean}
 */
export function isAllocatorRefusal(error) {
  return (
    typeof error === 'object' &&
    error !== null &&
    // @ts-expect-error refusal marker
    error.refusal === true &&
    // @ts-expect-error refusal marker
    typeof error.id === 'string'
  );
}

/**
 * @param {DevWorktreeRegistrySnapshot} snapshot
 * @param {string} slotId
 */
export function assertSlotIdUnused(snapshot, slotId) {
  for (const record of Object.values(snapshot.ownersByWorktree)) {
    if (record.slotId === slotId) {
      throw refusal(
        'slot-id-collision',
        `DNS-safe slot id collision: ${slotId}`,
      );
    }
  }
}

/**
 * @param {DevWorktreeRegistrySnapshot} snapshot
 * @returns {number}
 */
export function allocateNextSequence(snapshot) {
  const sequence = snapshot.nextSequence;
  snapshot.nextSequence = sequence + 1;
  const slotId = encodeDnsSafeSlotId(sequence);
  assertSlotIdUnused(snapshot, slotId);
  return sequence;
}

/**
 * Exclusive registry mutation lock via Linux flock on a persistent lock file.
 * Synchronous callback only; callback errors propagate and are not lock contention.
 *
 * @param {{
 *   registryRoot: string,
 *   lockTimeoutMs?: number,
 * }} options
 * @param {() => void} fn
 */
export function withRegistryLock(options, fn) {
  const lockTimeoutMs = options.lockTimeoutMs ?? 5_000;
  const waitSeconds = Math.max(1, Math.ceil(lockTimeoutMs / 1000));

  mkdirSync(options.registryRoot, { recursive: true });
  const legacyLockPath = lockFilePath(options.registryRoot);
  if (existsSync(legacyLockPath)) {
    throw refusal(
      'legacy-registry-lock',
      'Legacy owners.lock is present; upgrade every dev CLI worktree to the kernel flock lock (owners.lock.flock) before use. Remove owners.lock only when no old CLI remains. Concurrent old and new dev CLIs are unsupported.',
    );
  }

  assertKernelFlockReady();
  const lockPath = flockLockFilePath(options.registryRoot);
  try {
    return withExclusiveFlockLockFile(lockPath, waitSeconds, fn);
  } catch (error) {
    if (
      isAllocatorRefusal(error) &&
      /** @type {{ id: string }} */ (error).id === 'flock-exclusive-timeout'
    ) {
      throw refusal(
        'registry-lock-timeout',
        'Timed out waiting for the dev worktree registry lock.',
      );
    }
    throw error;
  }
}

/**
 * @param {DevWorktreeRegistrySnapshot} snapshot
 * @returns {Set<number>}
 */
export function collectReservedPorts(snapshot) {
  /** @type {Set<number>} */
  const ports = new Set();
  for (const record of Object.values(snapshot.ownersByWorktree)) {
    for (const value of Object.values(record.ports)) {
      ports.add(value);
    }
  }
  return ports;
}

/**
 * @param {string} registryRoot
 * @param {(snapshot: DevWorktreeRegistrySnapshot) => DevWorktreeOwnerRecord} mutator
 * @param {{ lockTimeoutMs?: number }} [lockOptions]
 * @returns {DevWorktreeOwnerRecord}
 */
export function mutateRegistry(registryRoot, mutator, lockOptions = {}) {
  return withRegistryLock({ registryRoot, ...lockOptions }, () => {
    const snapshot = readRegistry(registryRoot);
    const record = mutator(snapshot);
    writeRegistry(registryRoot, snapshot);
    return record;
  });
}

/**
 * @param {unknown} value
 * @returns {value is DevWorktreeOwnerRecord}
 */
function isOwnerShape(value) {
  if (!value || typeof value !== 'object') return false;
  const record = /** @type {DevWorktreeOwnerRecord} */ (value);
  const worktreeOk =
    record.worktreePath === null || typeof record.worktreePath === 'string';
  return (
    typeof record.slotId === 'string' &&
    worktreeOk &&
    typeof record.cluster === 'string' &&
    typeof record.namespace === 'string' &&
    record.ports !== null &&
    typeof record.ports === 'object'
  );
}

/**
 * @param {DevWorktreeOwnerRecord} record
 */
function assertCommonOwnerFields(record) {
  if (!isDnsSafeSlotId(record.slotId)) {
    throw refusal(
      'invalid-slot-id',
      `Slot id is not DNS-safe: ${record.slotId}`,
    );
  }
  if (record.cluster !== DEV_CLUSTER_NAME) {
    throw refusal(
      'invalid-cluster',
      `Cluster is not the dev cluster: ${record.cluster}`,
    );
  }
  if (record.namespace !== deriveDevNamespace(record.slotId)) {
    throw refusal(
      'invalid-namespace',
      `Namespace does not match slot ${record.slotId}: ${record.namespace}`,
    );
  }
  for (const port of Object.values(record.ports)) {
    if (!Number.isInteger(port) || port < 1 || port > 65535) {
      throw refusal(
        'invalid-port',
        `Port bundle contains an invalid port for ${record.slotId}.`,
      );
    }
  }
}

/**
 * @param {DevWorktreeOwnerRecord} record
 */
export function assertUnattachedReservation(record) {
  assertCommonOwnerFields(record);
  if (record.worktreePath !== null) {
    throw refusal(
      'invalid-reservation',
      'Unattached reservation must have null worktreePath.',
    );
  }
  if (record.processIdentity !== null) {
    throw refusal(
      'invalid-reservation',
      'Unattached reservation cannot store process identity.',
    );
  }
  if (record.lease !== null) {
    throw refusal(
      'invalid-reservation',
      'Unattached reservation cannot store a lease.',
    );
  }
  if (record.resourceUids && Object.keys(record.resourceUids).length > 0) {
    throw refusal(
      'invalid-reservation',
      'Unattached reservation cannot store resource UIDs.',
    );
  }
}

/**
 * @param {DevWorktreeOwnerRecord} record
 */
function assertOwnerIdentity(record) {
  assertCommonOwnerFields(record);
  if (record.worktreePath === null || typeof record.worktreePath !== 'string') {
    throw refusal(
      'invalid-checkout',
      'Attached environment requires an absolute checkout path.',
    );
  }
  if (!isAbsolute(record.worktreePath)) {
    throw refusal(
      'invalid-checkout',
      `Checkout path is not absolute: ${record.worktreePath}`,
    );
  }
}

/**
 * Strict v1 snapshot. Malformed records are refusals, never replaced.
 *
 * @param {unknown} raw
 * @returns {DevWorktreeRegistrySnapshot}
 */
export function validateRegistryV1(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    throw refusal('registry-corrupt', 'Registry v1 snapshot is not an object.');
  }
  const snapshot = /** @type {DevWorktreeRegistrySnapshot} */ (raw);
  if (snapshot.version !== REGISTRY_VERSION) {
    throw refusal(
      'registry-version',
      `Unsupported registry version: ${String(snapshot.version)}`,
    );
  }
  if (!Number.isInteger(snapshot.nextSequence) || snapshot.nextSequence < 1) {
    throw refusal('registry-corrupt', 'Registry nextSequence is invalid.');
  }
  if (
    !snapshot.ownersByWorktree ||
    typeof snapshot.ownersByWorktree !== 'object' ||
    Array.isArray(snapshot.ownersByWorktree)
  ) {
    throw refusal('registry-corrupt', 'Registry ownersByWorktree is missing.');
  }
  /** @type {Set<string>} */
  const ids = new Set();
  /** @type {Set<number>} */
  const ports = new Set();
  for (const [key, record] of Object.entries(snapshot.ownersByWorktree)) {
    if (!isOwnerShape(record)) {
      throw refusal(
        'registry-corrupt',
        `Owner record for ${key} is malformed.`,
      );
    }
    if (key !== record.worktreePath) {
      throw refusal(
        'invalid-checkout',
        `Checkout key ${key} does not match ${record.worktreePath}.`,
      );
    }
    assertOwnerIdentity(record);
    if (Object.hasOwn(record, 'apiFoundation')) {
      throw refusal(
        'api-foundation-v1',
        `Registry v1 record ${record.slotId} cannot carry an apiFoundation record.`,
      );
    }
    if (Object.hasOwn(record, 'agentWorker')) {
      throw refusal(
        'agent-worker-v1',
        `Registry v1 record ${record.slotId} cannot opt into the agent worker.`,
      );
    }
    if (ids.has(record.slotId)) {
      throw refusal(
        'duplicate-environment',
        `Duplicate environment id: ${record.slotId}`,
      );
    }
    ids.add(record.slotId);
    const unique = new Set(Object.values(record.ports));
    for (const port of unique) {
      if (ports.has(port)) {
        throw refusal(
          'duplicate-port',
          `Port ${port} is reserved by more than one environment.`,
        );
      }
      ports.add(port);
    }
    const sequence = Number(record.slotId.slice(4));
    if (sequence >= snapshot.nextSequence) {
      throw refusal(
        'registry-corrupt',
        `nextSequence ${snapshot.nextSequence} does not follow ${record.slotId}.`,
      );
    }
  }
  return snapshot;
}

/**
 * Strict optional agentWorker field on an attached v2 environment. The
 * Deployment UID never lives in resourceUids.
 *
 * @param {DevWorktreeOwnerRecord & { agentWorker?: unknown }} record
 */
function assertAgentWorkerField(record) {
  if (record.worktreePath === null) {
    throw refusal(
      'agent-worker-unattached',
      `Unattached reservation ${record.slotId} cannot carry an agentWorker record.`,
    );
  }
  try {
    validateAgentWorkerRecord(record.agentWorker);
  } catch (error) {
    throw toRegistryRefusal(error);
  }
  const worker = /** @type {{ deploymentUid: string | null }} */ (
    record.agentWorker
  );
  const uids = record.resourceUids ?? {};
  for (const [key, value] of Object.entries(uids)) {
    if (
      /agent/i.test(key) ||
      (worker.deploymentUid !== null && value === worker.deploymentUid)
    ) {
      throw refusal(
        'agent-worker-invalid',
        `resourceUids of ${record.slotId} must not carry the agent Deployment UID.`,
      );
    }
  }
}

/**
 * Strict optional apiFoundation field on an attached v2 environment only.
 * The API Deployment UID never lives in resourceUids, and a present Worker
 * record must be compatible with it.
 *
 * @param {DevWorktreeOwnerRecord & { apiFoundation?: unknown }} record
 */
function assertApiFoundationField(record) {
  if (record.worktreePath === null) {
    throw refusal(
      'api-foundation-unattached',
      `Unattached reservation ${record.slotId} cannot carry an apiFoundation record.`,
    );
  }
  try {
    validateApiFoundationRecord(record.apiFoundation);
    assertApiFoundationWorkerCompatible(
      record.apiFoundation,
      /** @type {any} */ (record).agentWorker ?? null,
    );
  } catch (error) {
    throw toRegistryRefusal(error);
  }
  const api = /** @type {{ deploymentUid: string | null }} */ (
    record.apiFoundation
  );
  for (const [key, value] of Object.entries(record.resourceUids ?? {})) {
    if (
      /api-?foundation/i.test(key) ||
      (api.deploymentUid !== null && value === api.deploymentUid)
    ) {
      throw refusal(
        'api-foundation-invalid',
        `resourceUids of ${record.slotId} must not carry the API Deployment UID.`,
      );
    }
  }
}

/**
 * @param {unknown} error
 * @returns {unknown}
 */
function toRegistryRefusal(error) {
  if (error instanceof ApiFoundationError) {
    return refusal(error.id, error.message);
  }
  if (error instanceof AgentWorkerError) {
    return refusal(error.id, error.message);
  }
  return error;
}

/**
 * @param {unknown} raw
 * @returns {DevEnvironmentRegistryV2}
 */
export function validateRegistryV2(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    throw refusal('registry-corrupt', 'Registry v2 snapshot is not an object.');
  }
  const snapshot = /** @type {DevEnvironmentRegistryV2} */ (raw);
  if (snapshot.version !== REGISTRY_VERSION_V2) {
    throw refusal(
      'registry-version',
      `Unsupported registry version: ${String(snapshot.version)}`,
    );
  }
  if (!Number.isInteger(snapshot.nextSequence) || snapshot.nextSequence < 1) {
    throw refusal('registry-corrupt', 'Registry nextSequence is invalid.');
  }
  if (
    !snapshot.environmentsById ||
    typeof snapshot.environmentsById !== 'object' ||
    Array.isArray(snapshot.environmentsById)
  ) {
    throw refusal('registry-corrupt', 'environmentsById is missing.');
  }
  if (
    !snapshot.defaultEnvironmentByCheckout ||
    typeof snapshot.defaultEnvironmentByCheckout !== 'object' ||
    Array.isArray(snapshot.defaultEnvironmentByCheckout)
  ) {
    throw refusal(
      'registry-corrupt',
      'defaultEnvironmentByCheckout is missing.',
    );
  }
  /** @type {Set<number>} */
  const ports = new Set();
  for (const [id, record] of Object.entries(snapshot.environmentsById)) {
    if (!isOwnerShape(record)) {
      throw refusal('registry-corrupt', `Environment ${id} is malformed.`);
    }
    if (id !== record.slotId) {
      throw refusal(
        'duplicate-environment',
        `Environment key ${id} does not match slot ${record.slotId}.`,
      );
    }
    if (record.worktreePath === null) {
      assertUnattachedReservation(record);
    } else {
      assertOwnerIdentity(record);
    }
    if (Object.hasOwn(record, 'agentWorker')) {
      assertAgentWorkerField(record);
    }
    if (Object.hasOwn(record, 'apiFoundation')) {
      assertApiFoundationField(record);
    }
    const sequence = Number(record.slotId.slice(4));
    if (
      !Number.isInteger(sequence) ||
      sequence < 1 ||
      sequence >= snapshot.nextSequence
    ) {
      throw refusal(
        'registry-corrupt',
        `nextSequence ${snapshot.nextSequence} does not follow recorded slot ${record.slotId}.`,
      );
    }
    const unique = new Set(Object.values(record.ports));
    for (const port of unique) {
      if (ports.has(port))
        throw refusal(
          'duplicate-port',
          `Port ${port} is reserved by more than one environment.`,
        );
      ports.add(port);
    }
  }
  /** @type {Set<string>} */
  const defaults = new Set();
  for (const [checkout, slotId] of Object.entries(
    snapshot.defaultEnvironmentByCheckout,
  )) {
    if (!isAbsolute(checkout))
      throw refusal(
        'invalid-checkout',
        `Default checkout is not absolute: ${checkout}`,
      );
    const record = snapshot.environmentsById[slotId];
    if (!record)
      throw refusal(
        'invalid-checkout',
        `Default ${slotId} is not an environment.`,
      );
    if (record.worktreePath === null) {
      throw refusal(
        'invalid-reservation',
        `Default mapping cannot target unattached reservation ${slotId}.`,
      );
    }
    if (record.worktreePath !== checkout) {
      throw refusal(
        'invalid-checkout',
        `Default checkout ${checkout} does not match ${slotId}.`,
      );
    }
    if (defaults.has(checkout))
      throw refusal(
        'invalid-checkout',
        `Checkout ${checkout} has more than one default.`,
      );
    defaults.add(checkout);
  }
  return snapshot;
}

/**
 * @param {string} registryRoot
 * @returns {DevEnvironmentRegistryV2}
 */
export function readExistingRegistryV2(registryRoot) {
  const parsed = readRegistryJson(registryRoot);
  if (parsed === null) {
    throw refusal(
      'registry-missing',
      'Dev environment registry does not exist; refusing to invent a counter.',
    );
  }
  return validateRegistryV2(parsed);
}

/**
 * @param {DevWorktreeRegistrySnapshot} snapshot
 * @returns {DevEnvironmentRegistryV2}
 */
export function convertRegistryV1ToV2(snapshot) {
  const v1 = validateRegistryV1(snapshot);
  /** @type {DevEnvironmentRegistryV2} */
  const v2 = {
    version: REGISTRY_VERSION_V2,
    nextSequence: v1.nextSequence,
    environmentsById: {},
    defaultEnvironmentByCheckout: {},
  };
  for (const [checkout, record] of Object.entries(v1.ownersByWorktree)) {
    v2.environmentsById[record.slotId] = {
      slotId: record.slotId,
      worktreePath: record.worktreePath,
      cluster: record.cluster,
      namespace: record.namespace,
      ports: { ...record.ports },
      processIdentity: record.processIdentity
        ? { ...record.processIdentity }
        : null,
      resourceUids: { ...record.resourceUids },
      lease: record.lease ? { ...record.lease } : null,
    };
    v2.defaultEnvironmentByCheckout[checkout] = record.slotId;
  }
  return validateRegistryV2(v2);
}

/**
 * @param {string} registryRoot
 * @returns {string}
 */
export function liveDevRegistryRoot() {
  const fromEnv = process.env.OFFSCREEN_DEV_WORKTREE_REGISTRY?.trim();
  if (fromEnv) return resolve(fromEnv);
  return join(
    homedir(),
    '.local',
    'state',
    'offscreen-rpg',
    'dev-worktree-registry',
  );
}

/**
 * @param {string} registryRoot
 * @param {string} liveRoot
 */
function assertNotLiveRegistry(registryRoot, liveRoot) {
  const left = existsSync(registryRoot)
    ? realpathSync(registryRoot)
    : resolve(registryRoot);
  const right = existsSync(liveRoot)
    ? realpathSync(liveRoot)
    : resolve(liveRoot);
  if (left === right) {
    throw refusal(
      'live-migration-refused',
      'Refusing to migrate the live host dev registry in this task.',
    );
  }
}

/**
 * Explicit v1→v2 cutover. Does not run unless authorizeCutover is true,
 * and never against the live host root during FU01.
 *
 * @param {string} registryRoot
 * @param {{
 *   authorizeCutover?: boolean,
 *   liveRoot?: string,
 *   copyFile?: (from: string, to: string) => void,
 *   writeSnapshot?: (root: string, snapshot: DevEnvironmentRegistryV2) => void,
 * }} [options]
 * @returns {DevEnvironmentRegistryV2}
 */
export function migrateRegistryV1ToV2(registryRoot, options = {}) {
  const liveRoot = options.liveRoot ?? liveDevRegistryRoot();
  const copyFile = options.copyFile ?? copyFileSync;
  const writeSnapshot = options.writeSnapshot ?? writeRegistry;
  return withRegistryLock({ registryRoot }, () => {
    assertNotLiveRegistry(registryRoot, liveRoot);
    const raw = readRegistryJson(registryRoot);
    if (raw === null)
      throw refusal('registry-corrupt', 'No v1 registry exists to migrate.');
    const original = readFileSync(registryFilePath(registryRoot), 'utf8');
    const v1 = validateRegistryV1(raw);
    const v2 = convertRegistryV1ToV2(v1);
    if (options.authorizeCutover !== true) {
      throw refusal(
        'migration-unauthorized',
        'Registry cutover requires explicit authorization.',
      );
    }
    const file = registryFilePath(registryRoot);
    const backup = join(registryRoot, REGISTRY_V1_BACKUP);
    try {
      copyFile(file, backup);
    } catch (error) {
      throw refusal(
        'backup-failed',
        `Registry backup failed: ${/** @type {Error} */ (error).message}`,
      );
    }
    try {
      writeSnapshot(registryRoot, v2);
    } catch (error) {
      writeFileSync(file, original, 'utf8');
      throw refusal(
        'registry-write-failed',
        `Registry v2 write failed: ${/** @type {Error} */ (error).message}`,
      );
    }
    const written = readRegistryJson(registryRoot);
    return validateRegistryV2(written);
  });
}

/**
 * Live host cutover. Separate from migrateRegistryV1ToV2 so the FU01 live
 * refusal stays intact. Requires an already-passing preflight and explicit
 * authorization. Does not stop processes or change workload state.
 *
 * @param {string} registryRoot
 * @param {{ ok?: boolean, sessionsVerified?: boolean }} preflight
 * @param {{ authorizeLiveCutover?: boolean }} [options]
 */
export function cutoverAuthorizedLiveRegistry(
  registryRoot,
  preflight,
  options = {},
) {
  if (options.authorizeLiveCutover !== true) {
    throw refusal(
      'migration-unauthorized',
      'Live registry cutover requires explicit authorization.',
    );
  }
  if (
    !preflight ||
    preflight.ok !== true ||
    preflight.sessionsVerified !== true
  ) {
    throw refusal(
      'cutover-preflight-failed',
      'Live cutover requires a passing session preflight.',
    );
  }
  const liveRoot = liveDevRegistryRoot();
  const left = existsSync(registryRoot)
    ? realpathSync(registryRoot)
    : resolve(registryRoot);
  const right = existsSync(liveRoot)
    ? realpathSync(liveRoot)
    : resolve(liveRoot);
  if (left !== right) {
    throw refusal(
      'live-migration-refused',
      'Authorized live cutover only applies to the real host registry.',
    );
  }
  return withRegistryLock({ registryRoot }, () => {
    const file = registryFilePath(registryRoot);
    const original = readFileSync(file, 'utf8');
    const raw = JSON.parse(original);
    const v1 = validateRegistryV1(raw);
    const v2 = convertRegistryV1ToV2(v1);
    validateRegistryV2(v2);
    const backup = join(registryRoot, REGISTRY_V1_BACKUP);
    if (existsSync(backup)) {
      throw refusal(
        'backup-failed',
        'A v1 backup already exists; refusing to overwrite it.',
      );
    }
    try {
      copyFileSync(file, backup);
    } catch (error) {
      throw refusal(
        'backup-failed',
        `Registry backup failed: ${/** @type {Error} */ (error).message}`,
      );
    }
    try {
      writeRegistry(registryRoot, v2);
    } catch (error) {
      writeFileSync(file, original, 'utf8');
      throw refusal(
        'registry-write-failed',
        `Registry v2 write failed: ${/** @type {Error} */ (error).message}`,
      );
    }
    const written = readFileSync(file, 'utf8');
    const receipt = {
      cutoverAt: new Date().toISOString(),
      v2Sha256: createHash('sha256').update(written).digest('hex'),
      backup,
      slotIds: Object.keys(v2.environmentsById),
      recovery:
        'Restore owners.json.v1-backup only through rollbackLiveRegistryCutover while the v2 hash still matches this receipt.',
    };
    writeFileSync(
      join(registryRoot, REGISTRY_CUTOVER_RECEIPT),
      `${JSON.stringify(receipt)}\n`,
      'utf8',
    );
    return validateRegistryV2(JSON.parse(written));
  });
}

/**
 * Restores the v1 backup only when the current file is still the cutover v2.
 *
 * @param {string} registryRoot
 */
export function rollbackLiveRegistryCutover(registryRoot) {
  return withRegistryLock({ registryRoot }, () => {
    const receiptPath = join(registryRoot, REGISTRY_CUTOVER_RECEIPT);
    if (!existsSync(receiptPath)) {
      throw refusal(
        'cutover-receipt-missing',
        'No cutover receipt; refusing to restore a backup.',
      );
    }
    const receipt = JSON.parse(readFileSync(receiptPath, 'utf8'));
    const file = registryFilePath(registryRoot);
    const current = readFileSync(file, 'utf8');
    const hash = createHash('sha256').update(current).digest('hex');
    if (hash !== receipt.v2Sha256) {
      throw refusal(
        'rollback-refused',
        'Registry changed after cutover; refusing to overwrite it with the v1 backup.',
      );
    }
    const backup = join(registryRoot, REGISTRY_V1_BACKUP);
    writeFileSync(file, readFileSync(backup, 'utf8'), 'utf8');
    return validateRegistryV1(JSON.parse(readFileSync(file, 'utf8')));
  });
}

/**
 * @param {DevEnvironmentRegistryV2} snapshot
 * @param {string} slotId
 * @returns {DevWorktreeOwnerRecord}
 */
export function lookupEnvironment(snapshot, slotId) {
  const record = snapshot.environmentsById[slotId];
  if (!record)
    throw refusal('unknown-environment', `Unknown environment id: ${slotId}`);
  return record;
}

/**
 * @param {DevEnvironmentRegistryV2} snapshot
 * @param {string} checkout
 * @returns {DevWorktreeOwnerRecord | null}
 */
export function lookupDefaultEnvironment(snapshot, checkout) {
  const slotId = snapshot.defaultEnvironmentByCheckout[checkout];
  if (!slotId) return null;
  return lookupEnvironment(snapshot, slotId);
}

/**
 * @param {DevEnvironmentRegistryV2} snapshot
 * @returns {DevWorktreeOwnerRecord[]}
 */
export function listEnvironments(snapshot) {
  return Object.values(snapshot.environmentsById);
}

/**
 * @param {DevEnvironmentRegistryV2} snapshot
 * @returns {Set<number>}
 */
export function collectReservedPortsV2(snapshot) {
  /** @type {Set<number>} */
  const ports = new Set();
  for (const record of Object.values(snapshot.environmentsById)) {
    for (const value of Object.values(record.ports)) ports.add(value);
  }
  return ports;
}

/**
 * Read the validated optional agentWorker record of one attached v2 slot.
 * Absent returns null. Read-only; no lock.
 *
 * @param {string} registryRoot
 * @param {string} slotId
 * @returns {object | null}
 */
export function readAgentWorkerRecord(registryRoot, slotId) {
  const snapshot = readExistingRegistryV2(registryRoot);
  const record = lookupEnvironment(snapshot, slotId);
  if (record.worktreePath === null) {
    throw refusal(
      'agent-worker-unattached',
      `Environment ${slotId} is an unattached reservation.`,
    );
  }
  return /** @type {any} */ (record).agentWorker ?? null;
}

/**
 * Compare-and-write of exactly one slot's agentWorker record. The caller must
 * hold the slot operation lock handle for that slot; the registry lock is taken
 * only for the brief reread/compare/write (slot lock first, never nested the
 * other way). The write re-reads the current snapshot inside the lock and
 * changes only the selected slot's agentWorker field, so sibling slot updates
 * are preserved and no stale full snapshot is ever written.
 *
 * `expected` is the complete current record (null = absent). A mismatch, any
 * disallowed transition, an unresolved pending custody being cleared, a v1 or
 * unattached target, or a released/foreign slot lock refuses with the old
 * durable record intact.
 *
 * Optional `admit` is a SYNCHRONOUS predicate run inside the registry lock after
 * the expected-record check and before the write. It receives a private copy of
 * the freshly read snapshot (so cross-slot reservations are summed atomically
 * with the write). A non-ok result, a throw or an async (thenable) result
 * refuses with `agent-worker-capacity` and leaves the registry bytes unchanged.
 * No awaits or external commands may happen while the lock is held.
 *
 * @param {{
 *   registryRoot: string,
 *   slotId: string,
 *   slotLock: { slotId: string, registryRoot: string, isHeld: () => boolean },
 *   expected: object | null,
 *   next: object | null,
 *   noUnknownMutation?: boolean,
 *   admit?: (snapshot: object, context: { slotId: string }) => { ok: boolean, detail?: string },
 *   lockTimeoutMs?: number,
 * }} options
 * @returns {{ agentWorker: object | null }}
 */
export function compareAndWriteAgentWorker(options) {
  const { registryRoot, slotId, slotLock } = options;
  if (
    !slotLock ||
    typeof slotLock.isHeld !== 'function' ||
    slotLock.slotId !== slotId ||
    slotLock.registryRoot !== resolve(registryRoot) ||
    !slotLock.isHeld()
  ) {
    throw refusal(
      'agent-worker-slot-lock',
      `The held slot operation lock for ${slotId} is required.`,
    );
  }
  try {
    if (options.expected !== null) validateAgentWorkerRecord(options.expected);
    if (options.next !== null) validateAgentWorkerRecord(options.next);
    assertAgentWorkerTransition(options.expected, options.next, {
      noUnknownMutation: options.noUnknownMutation === true,
    });
  } catch (error) {
    throw toRegistryRefusal(error);
  }
  return withRegistryLock(
    { registryRoot, lockTimeoutMs: options.lockTimeoutMs },
    () => {
      const snapshot = readExistingRegistryV2(registryRoot);
      const record = /** @type {any} */ (lookupEnvironment(snapshot, slotId));
      if (record.worktreePath === null) {
        throw refusal(
          'agent-worker-unattached',
          `Environment ${slotId} is an unattached reservation.`,
        );
      }
      const current = record.agentWorker ?? null;
      if (!isDeepStrictEqual(current, options.expected)) {
        throw refusal(
          'agent-worker-stale',
          `agentWorker record of ${slotId} no longer matches the expected predecessor.`,
        );
      }
      if (options.admit !== undefined) {
        let verdict;
        try {
          verdict = options.admit(structuredClone(snapshot), { slotId });
        } catch {
          verdict = { ok: false, detail: 'admission predicate failed' };
        }
        if (verdict && typeof verdict.then === 'function') {
          throw refusal('agent-worker-capacity', 'admission predicate must be synchronous');
        }
        if (verdict?.ok !== true) {
          throw refusal('agent-worker-capacity', verdict?.detail ?? 'capacity admission refused');
        }
      }
      if (options.next === null) {
        delete record.agentWorker;
      } else {
        record.agentWorker = structuredClone(options.next);
      }
      validateRegistryV2(snapshot);
      writeRegistry(registryRoot, snapshot);
      return { agentWorker: record.agentWorker ?? null };
    },
  );
}

/**
 * @param {any} lock
 * @param {string} registryRoot
 * @param {string} slotId
 */
function assertApiSlotLock(lock, registryRoot, slotId) {
  if (
    !lock ||
    typeof lock.isHeld !== 'function' ||
    lock.slotId !== slotId ||
    lock.registryRoot !== resolve(registryRoot) ||
    !lock.isHeld()
  ) {
    throw refusal(
      'api-foundation-slot-lock',
      `The held slot operation lock for ${slotId} is required.`,
    );
  }
}

/**
 * Synchronous capacity predicate, run inside the registry lock before write.
 * Throw, non-ok and thenable results refuse with `api-foundation-capacity`.
 *
 * @param {Function | undefined} admit
 * @param {object} snapshot
 * @param {string} slotId
 */
function runApiAdmit(admit, snapshot, slotId) {
  if (admit === undefined) return;
  let verdict;
  try {
    verdict = admit(structuredClone(snapshot), { slotId });
  } catch {
    verdict = { ok: false, detail: 'admission predicate failed' };
  }
  if (verdict && typeof verdict.then === 'function') {
    throw refusal(
      'api-foundation-capacity',
      'admission predicate must be synchronous',
    );
  }
  if (verdict?.ok !== true) {
    throw refusal(
      'api-foundation-capacity',
      verdict?.detail ?? 'capacity admission refused',
    );
  }
}

/**
 * Read the validated optional apiFoundation record of one attached v2 slot.
 * Absent returns null. Read-only; no lock.
 *
 * @param {string} registryRoot
 * @param {string} slotId
 * @returns {object | null}
 */
export function readApiFoundationRecord(registryRoot, slotId) {
  const snapshot = readExistingRegistryV2(registryRoot);
  const record = lookupEnvironment(snapshot, slotId);
  if (record.worktreePath === null) {
    throw refusal(
      'api-foundation-unattached',
      `Environment ${slotId} is an unattached reservation.`,
    );
  }
  return /** @type {any} */ (record).apiFoundation ?? null;
}

/**
 * Compare-and-write of exactly one slot's apiFoundation record, same slot lock
 * + synchronous registry lock + exact-predecessor pattern as
 * compareAndWriteAgentWorker. Sibling fields and slots are preserved. The
 * current Worker record (if any) must remain compatible with `next`.
 *
 * `journalAdvance: true` is the only way to change the journal checkpoint:
 * same phase, all other fields identical, same device/inode, records +1,
 * bytes strictly larger. Ordinary transitions preserve the journal exactly.
 * `headerOnlyPreEffect` (with `noUnknownMutation`) is the caller's proof for
 * rollback of a header-only prepare-pending record to absent.
 *
 * @param {{
 *   registryRoot: string,
 *   slotId: string,
 *   slotLock: { slotId: string, registryRoot: string, isHeld: () => boolean },
 *   expected: object | null,
 *   next: object | null,
 *   noUnknownMutation?: boolean,
 *   headerOnlyPreEffect?: boolean,
 *   journalAdvance?: boolean,
 *   admit?: (snapshot: object, context: { slotId: string }) => { ok: boolean, detail?: string },
 *   lockTimeoutMs?: number,
 * }} options
 * @returns {{ apiFoundation: object | null }}
 */
export function compareAndWriteApiFoundation(options) {
  const { registryRoot, slotId } = options;
  assertApiSlotLock(
    options.slotLock ?? /** @type {any} */ (options).lockHandle,
    registryRoot,
    slotId,
  );
  try {
    if (options.expected !== null) validateApiFoundationRecord(options.expected);
    if (options.next !== null) validateApiFoundationRecord(options.next);
    assertApiFoundationTransition(options.expected, options.next, {
      noUnknownMutation: options.noUnknownMutation === true,
      headerOnlyPreEffect: options.headerOnlyPreEffect === true,
      journalAdvance: options.journalAdvance === true,
    });
  } catch (error) {
    throw toRegistryRefusal(error);
  }
  return withRegistryLock(
    { registryRoot, lockTimeoutMs: options.lockTimeoutMs },
    () => {
      const snapshot = readExistingRegistryV2(registryRoot);
      const record = /** @type {any} */ (lookupEnvironment(snapshot, slotId));
      if (record.worktreePath === null) {
        throw refusal(
          'api-foundation-unattached',
          `Environment ${slotId} is an unattached reservation.`,
        );
      }
      const current = record.apiFoundation ?? null;
      if (!isDeepStrictEqual(current, options.expected)) {
        throw refusal(
          'api-foundation-stale',
          `apiFoundation record of ${slotId} no longer matches the expected predecessor.`,
        );
      }
      try {
        assertApiFoundationWorkerCompatible(
          options.next,
          record.agentWorker ?? null,
        );
      } catch (error) {
        throw toRegistryRefusal(error);
      }
      runApiAdmit(options.admit, snapshot, slotId);
      if (options.next === null) {
        delete record.apiFoundation;
      } else {
        record.apiFoundation = structuredClone(options.next);
      }
      validateRegistryV2(snapshot);
      writeRegistry(registryRoot, snapshot);
      return { apiFoundation: record.apiFoundation ?? null };
    },
  );
}

/**
 * Paired agentWorker + apiFoundation compare-and-write for first reservation
 * and proven pre-effect rollback ONLY. Both complete expected records must
 * match; both next records are validated, share one namespace and Worker
 * compatibility; transitions are checked with no journal advance. Clearing a
 * non-null API record requires `noUnknownMutation: true`, which also asserts the
 * header-only pre-effect proof (the transition additionally requires an exact
 * header-only prepare-pending record). `admit` is synchronous and runs under the
 * registry lock before the single write; no Promise is returned or awaited.
 *
 * @param {{
 *   registryRoot: string,
 *   slotId: string,
 *   lockHandle: { slotId: string, registryRoot: string, isHeld: () => boolean },
 *   expectedAgent: object | null,
 *   expectedApi: object | null,
 *   nextAgent: object | null,
 *   nextApi: object | null,
 *   admit?: (snapshot: object, context: { slotId: string }) => { ok: boolean, detail?: string },
 *   noUnknownMutation?: boolean,
 *   lockTimeoutMs?: number,
 * }} options
 * @returns {{ agentWorker: object | null, apiFoundation: object | null }}
 */
export function compareAndWriteOptionalRoles(options) {
  const { registryRoot, slotId } = options;
  assertApiSlotLock(options.lockHandle, registryRoot, slotId);
  for (const key of ['expectedAgent', 'expectedApi', 'nextAgent', 'nextApi']) {
    if (/** @type {any} */ (options)[key] === undefined) {
      throw refusal(
        'api-foundation-invalid',
        `${key} must be a record or null (absent); undefined is unknown.`,
      );
    }
  }
  try {
    for (const w of [options.expectedAgent, options.nextAgent]) {
      if (w !== null) validateAgentWorkerRecord(w);
    }
    for (const a of [options.expectedApi, options.nextApi]) {
      if (a !== null) validateApiFoundationRecord(a);
    }
    assertAgentWorkerTransition(options.expectedAgent, options.nextAgent, {
      noUnknownMutation: options.noUnknownMutation === true,
    });
    assertApiFoundationTransition(options.expectedApi, options.nextApi, {
      noUnknownMutation: options.noUnknownMutation === true,
      headerOnlyPreEffect: options.noUnknownMutation === true,
      journalAdvance: false,
    });
    assertApiFoundationWorkerCompatible(options.nextApi, options.nextAgent);
  } catch (error) {
    throw toRegistryRefusal(error);
  }
  return withRegistryLock(
    { registryRoot, lockTimeoutMs: options.lockTimeoutMs },
    () => {
      const snapshot = readExistingRegistryV2(registryRoot);
      const record = /** @type {any} */ (lookupEnvironment(snapshot, slotId));
      if (record.worktreePath === null) {
        throw refusal(
          'api-foundation-unattached',
          `Environment ${slotId} is an unattached reservation.`,
        );
      }
      if (
        !isDeepStrictEqual(record.agentWorker ?? null, options.expectedAgent) ||
        !isDeepStrictEqual(record.apiFoundation ?? null, options.expectedApi)
      ) {
        throw refusal(
          'api-foundation-stale',
          `Optional role records of ${slotId} no longer match the expected predecessors.`,
        );
      }
      runApiAdmit(options.admit, snapshot, slotId);
      if (options.nextAgent === null) delete record.agentWorker;
      else record.agentWorker = structuredClone(options.nextAgent);
      if (options.nextApi === null) delete record.apiFoundation;
      else record.apiFoundation = structuredClone(options.nextApi);
      validateRegistryV2(snapshot);
      writeRegistry(registryRoot, snapshot);
      return {
        agentWorker: record.agentWorker ?? null,
        apiFoundation: record.apiFoundation ?? null,
      };
    },
  );
}
