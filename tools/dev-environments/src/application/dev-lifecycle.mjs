import { createConnection } from 'node:net';
import { randomUUID } from 'node:crypto';
import { spawn, spawnSync } from 'node:child_process';
import { existsSync, readFileSync, unlinkSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { performance } from 'node:perf_hooks';
import {
  allocateDevWorktreeOwner,
  isAllocatorRefusal,
} from '../domain/dev-worktree-allocator.mjs';
import {
  acquireSlotOperationLock,
  readExistingRegistryV2,
} from '../domain/dev-worktree-registry.mjs';
import {
  collectDefaultProbes,
  runStackPreflight,
} from '../../../../scripts/repo-tools/stack-preflight.mjs';
import {
  applySelectedSlotHostReadiness,
  assessWebDevServerReadiness,
  buildReadyUrls,
  collectSelectedSlotReadiness,
  collectWebDevServerReadiness,
  LAB_RESOURCES,
  resolveDevImageConfigIds,
} from '../application/dev-status.mjs';
import {
  assessOwnedProcess,
  observeProcessIncarnation,
  readProcessStartTicks,
} from '../domain/dev-process-identity.mjs';
import {
  environmentSessionPath,
  environmentSessionRoot,
  hasPendingSpawn,
  isAllocatorRefusal as isSelectionRefusal,
  readEnvironmentSession,
  readEnvironmentSessionState,
  observeV2SessionOwnership,
  writeEnvironmentSessionVerified,
  desiredLeftoverRoles,
  parkSelectedEnvironment,
  withSlotEnvironmentOperationLock,
  writeEnvironmentSession,
} from '../domain/dev-environment-session.mjs';
import { writeDevSessionJsonAtomically } from '../domain/dev-session-json.mjs';
import { reconcileOwnedDevSlot } from '../application/dev-slot-startup.mjs';
import { createLiveAgentDeps } from '../application/dev-agent-startup.mjs';
import { buildAgentParkInputs } from '../application/dev-agent-park.mjs';
import {
  completeAgentActivation,
  buildAgentTiltEnv,
  evaluateAgentReadiness,
  prepareAgentHandoff,
} from '../application/dev-agent-observation.mjs';
import { buildApiParkInputs } from '../application/dev-api-foundation-park.mjs';
import {
  buildApiTiltEnv,
  completeApiActivation,
  readApiNamespaceObject,
  evaluateApiReadiness,
  prepareApiHandoff,
} from '../application/dev-api-foundation-observation.mjs';
import { rollbackFirstPairedIntent } from '../application/dev-api-foundation-startup.mjs';
import { verifyAdmittedApiImage } from '../../../../infra/images/distribution/kind-image-loader.mjs';
import {
  fingerprintDevImageContext,
  UNION_ROLE_FILTER,
} from '../../../../infra/images/development/image-plan.mjs';
import {
  beginMonitorOperation,
  beginRollbackMonitorSpan,
  beginStartupTiming,
  announceDevStartup,
  bindStartupTimingCallback,
  startupTimingChildEnv,
  withStartupTimingScope,
  emitStartupOutcomeBeforeCleanup,
  endRollbackMonitorSpan,
  finishStartupTiming,
  getStartupOperationId,
  recordPhase,
  timePhase,
} from '../application/dev-startup-timing.mjs';

export { parkSelectedEnvironment as parkSelectedDevEnvironment } from '../domain/dev-environment-session.mjs';

const REPO_ROOT = resolve(
  dirname(fileURLToPath(import.meta.url)),
  '../../../../',
);
const LOOPBACK = '127.0.0.1';
const GAME_PORT = 3000;
const TILT_PORT = 10350;

/** @typedef {{
 *   pid: number | null,
 *   processStartTicks?: string | null,
 *   slotId: string,
 *   namespace: string,
 *   gamePort: number,
 *   tiltPort: number,
 *   startedAt: string,
 *   stopped?: boolean,
 *   stoppedAt?: string,
 * }} DevSessionRecord */

/**
 * @param {string} worktree
 * @returns {string}
 */
export function devSessionPath(worktree) {
  return join(resolve(worktree), '.offscreen', 'dev-session.json');
}

/**
 * @param {string} worktree
 * @returns {DevSessionRecord | null}
 */
export function readDevSession(worktree) {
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
 * @param {string} worktree
 * @param {DevSessionRecord} session
 */
export function writeDevSession(worktree, session) {
  writeDevSessionJsonAtomically(devSessionPath(worktree), session);
}

/**
 * @param {string} worktree
 * @returns {{ hadSession: boolean, signalled: boolean }}
 */
export function stopDevSession(worktree, deps = {}) {
  const file = devSessionPath(worktree);
  if (!existsSync(file)) {
    return { hadSession: false, signalled: false, reason: 'no_session' };
  }

  const session = readDevSession(worktree);
  if (!session) {
    try {
      unlinkSync(file);
    } catch {
      // ignore
    }
    return {
      hadSession: false,
      signalled: false,
      reason: 'unreadable_session',
    };
  }

  const signal = deps.signal ?? ((pid, sig) => process.kill(pid, sig));
  const ownership = assessOwnedProcess(session, {
    pidAlive: deps.pidAlive ?? pidAlive,
    readStartTicks:
      deps.readStartTicks ?? ((pid) => readProcessStartTicks(pid)),
  });
  let signalled = false;
  if (ownership.owned) {
    try {
      signal(Number(session.pid), 'SIGTERM');
      signalled = true;
    } catch {
      // ignore
    }
  }
  const forwardOwnership = assessOwnedProcess(
    {
      pid: session.forwardPid,
      processStartTicks: session.forwardStartTicks,
    },
    {
      pidAlive: deps.pidAlive ?? pidAlive,
      readStartTicks:
        deps.readStartTicks ?? ((pid) => readProcessStartTicks(pid)),
    },
  );
  if (forwardOwnership.owned) {
    try {
      signal(Number(session.forwardPid), 'SIGTERM');
    } catch {
      // ignore
    }
  }

  if (ownership.owned) {
    try {
      unlinkSync(file);
    } catch {
      // ignore
    }
  }

  return {
    hadSession: true,
    signalled,
    scaled: false,
    reason: ownership.reason,
    sessionRetained: !ownership.owned,
  };
}

const SLOT_NAMESPACE = /^offscreen-dev-[1-9][0-9]*$/;
const SLOT_WORKLOADS = [
  'game-web',
  'game-api',
  'game-authority',
  'game-control',
  'game-executor',
  'game-relay',
];

/**
 * Scale only this slot's application deployments to zero. Tenants stay.
 *
 * @param {string} namespace
 * @param {typeof spawnSync} [spawnFn]
 */
export function scaleDevSlotWorkloads(
  namespace,
  spawnFn = spawnSync,
  roles = SLOT_WORKLOADS,
) {
  if (!SLOT_NAMESPACE.test(namespace)) {
    throw new Error(`refusing to scale workloads in ${namespace}`);
  }
  const selected = roles.filter((role) => SLOT_WORKLOADS.includes(role));
  if (selected.length !== roles.length) {
    throw new Error(`refusing to scale unknown workloads in ${namespace}`);
  }
  const result = spawnFn(
    'kubectl',
    [
      '--context',
      'kind-offscreen-dev',
      '-n',
      namespace,
      'scale',
      'deploy',
      ...selected,
      '--replicas=0',
    ],
    { encoding: 'utf8' },
  );
  if (result.status !== 0) {
    throw new Error(result.stderr || `scale failed for ${namespace}`);
  }
  return namespace;
}

const OWNED_STARTUP_WINDOW_MS = 900_000;

const DEV_LAUNCH_HOST_REFUSAL_IDS = Object.freeze(
  new Set([
    'missing-docker',
    'missing-kind',
    'missing-kubectl',
    'docker-daemon',
    'memory-low',
    'memory-unknown',
  ]),
);

/**
 * @param {{ ok: boolean, refusals?: DevRefusal[] }} preflight
 * @returns {DevRefusal[]}
 */
export function collectDevLaunchHostRefusals(preflight) {
  if (preflight.ok) return [];
  return (preflight.refusals ?? []).filter((refusal) =>
    DEV_LAUNCH_HOST_REFUSAL_IDS.has(refusal.id),
  );
}

/**
 * @param {DevSessionRecord | null} session
 * @param {{ pidAlive: (pid: number) => boolean, readStartTicks: (pid: number) => string | null }} processDeps
 * @param {'game' | 'tilt'} kind
 */
function verifiedOwnedPortHolder(session, processDeps, kind) {
  if (!session) return false;
  if (kind === 'tilt') {
    return assessOwnedProcess(session, processDeps).owned;
  }
  return assessOwnedProcess(
    {
      pid: session.forwardPid,
      processStartTicks: session.forwardStartTicks,
    },
    processDeps,
  ).owned;
}

/**
 * @param {{
 *   gamePort: number,
 *   tiltPort: number,
 *   session: DevSessionRecord | null,
 *   probeOccupied: typeof probeLoopbackPortOccupied,
 *   processDeps: { pidAlive: (pid: number) => boolean, readStartTicks: (pid: number) => string | null },
 * }} input
 * @returns {Promise<DevRefusal[]>}
 */
export async function collectDevLaunchPortRefusals(input) {
  /** @type {DevRefusal[]} */
  const refusals = [];
  const gameSeen = await observeLoopbackPort(input.probeOccupied, input.gamePort);
  const tiltSeen = await observeLoopbackPort(input.probeOccupied, input.tiltPort);
  for (const [label, port, seen, holder] of [
    ['game', input.gamePort, gameSeen, 'game'],
    ['tilt', input.tiltPort, tiltSeen, 'tilt'],
  ]) {
    if (seen === 'unknown') {
      refusals.push({
        id: `unverified-${label}-port`,
        message: `${LOOPBACK}:${port} could not be proven free or owned; refusing admission.`,
      });
    } else if (
      seen === 'occupied' &&
      !verifiedOwnedPortHolder(input.session, input.processDeps, holder)
    ) {
      refusals.push({
        id: `foreign-${label}-port`,
        message: `${LOOPBACK}:${port} is in use by a non-owned listener.`,
      });
    }
  }
  return refusals;
}

/** Same 50ms poll explicit `pnpm dev:stop` uses while an owned process exits. */
function waitOwnedProcessExitPoll() {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 50);
}

/**
 * Park the attempted slot after a failed fresh start. Reservation and tenants stay.
 * A failed park is rollback-incomplete and is not reported as parked.
 * @param {{
 *   worktree: string,
 *   owner: { slotId: string, worktreePath: string, namespace: string, ports: { game: number, tilt: number }, resourceUids?: Record<string, string> | null },
 *   registryRoot: string,
 *   reason: string,
 *   signal?: (pid: number, signal: string) => void,
 *   pidAlive?: (pid: number) => boolean,
 *   readStartTicks?: (pid: number) => string | null,
 *   scaleRole?: (namespace: string, role: string) => void,
 *   readDesiredReplicas?: (namespace: string) => Record<string, number>,
 *   slotLock?: { isHeld: () => boolean } | null,
 *   readAgentWorkerRecord?: (registryRoot: string, slotId: string) => object | null,
 *   agentPark?: Record<string, any>,
 *   agentParkTimeoutMs?: number,
 *   readApiFoundationRecord?: (registryRoot: string, slotId: string) => object | null,
 *   apiPark?: Record<string, any>,
 *   apiParkTimeoutMs?: number,
 *   ownedProcessPoll?: () => void,
 *   log?: (line: string) => void,
 *   workloadsTouched?: boolean,
 *   ephemeralChildren?: ReadonlyArray<{
 *     pid: number,
 *     processStartTicks?: string | null,
 *   }>,
 * }} input
 */
export function rollbackFailedOwnedStartup(input) {
  const log = input.log ?? ((line) => console.error(line));
  const namespace = input.owner.namespace;
  const ownedResources = {
    slotId: input.owner.slotId,
    namespace,
    workloads: [...SLOT_WORKLOADS],
    resourceUids: input.owner.resourceUids ?? null,
  };
  const sessionRoot = environmentSessionRoot(input.registryRoot);
  const environmentSession = readEnvironmentSession(
    sessionRoot,
    input.owner.slotId,
  );
  const signal =
    input.signal ?? ((childPid, sig) => process.kill(childPid, sig));
  const workloadsTouched = input.workloadsTouched !== false;
  // The selected current durable record, never the stale session or a flag.
  const agentInputs = buildAgentParkInputs({
    registryRoot: input.registryRoot,
    owner: input.owner,
    slotLock: input.slotLock,
    deps: input,
  });
  const agentRecord = agentInputs.agentWorkerRecord;
  const apiInputs = buildApiParkInputs({
    registryRoot: input.registryRoot,
    owner: input.owner,
    slotLock: input.slotLock,
    deps: input,
  });
  const apiRecord = apiInputs.apiFoundationRecord;
  if (!environmentSession) {
    try {
      for (const child of input.ephemeralChildren ?? []) {
        // v2: only a captured PID+ticks identity that is verified owned right
        // now may be signalled; never a bare PID.
        if (
          input.v2 === true &&
          observeProcessIncarnation(child, {
            pidAlive: input.pidAlive,
            readStartTicks: input.readStartTicks,
          }).state !== 'owned'
        ) {
          continue;
        }
        if (Number.isInteger(child?.pid) && child.pid > 0) {
          try {
            signal(child.pid, 'SIGTERM');
          } catch {
            // ignore
          }
        }
      }
      stopDevSession(input.worktree, {
        signal: input.signal,
        pidAlive: input.pidAlive,
        readStartTicks: input.readStartTicks,
      });
      if (agentInputs.agentWorkerReadError) {
        throw new Error(agentInputs.agentWorkerReadError);
      }
      if (apiInputs.apiFoundationReadError) {
        throw new Error(apiInputs.apiFoundationReadError);
      }
      // Without a session an active or pending optional role is never parked
      // or released; only a retained parked record may proceed (verified).
      if (agentRecord && agentRecord.phase !== 'parked') {
        throw new Error('agent_worker_missing_session');
      }
      if (apiRecord && apiRecord.phase !== 'parked') {
        throw new Error('api_foundation_missing_session');
      }
      if (!workloadsTouched) {
        log(`startup-aborted: ${input.reason}; ${namespace}`);
        return {
          ok: true,
          id: 'startup-aborted',
          parked: false,
          ownedResources,
        };
      }
      const scaleAll = input.scaleRole
        ? SLOT_WORKLOADS.forEach((role) => input.scaleRole(namespace, role))
        : scaleDevSlotWorkloads(namespace);
      void scaleAll;
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      log(
        `rollback-incomplete: ${input.reason}; ${message}; ${JSON.stringify(ownedResources)}`,
      );
      return {
        ok: false,
        id: 'rollback-incomplete',
        parked: false,
        ownedResources,
      };
    }
    const desired = (
      input.readDesiredReplicas ?? ((ns) => readDevSlotDesiredReplicas(ns))
    )(namespace);
    const leftover = desiredLeftoverRoles(desired, agentRecord, apiRecord);
    if (leftover.length > 0) {
      log(
        `rollback-incomplete: ${input.reason}; replicas still desired; ${JSON.stringify({ ...ownedResources, leftover })}`,
      );
      return {
        ok: false,
        id: 'rollback-incomplete',
        parked: false,
        ownedResources: { ...ownedResources, leftover },
      };
    }
    if (apiRecord) {
      // Retained parked API first (then the Worker): same zero evidence, no write.
      const verified = apiInputs.parkApiFoundation(apiRecord);
      if (verified?.ok !== true) {
        log(
          `rollback-incomplete: ${input.reason}; ${verified?.reason ?? 'api_foundation_park_failed'}; ${JSON.stringify(ownedResources)}`,
        );
        return { ok: false, id: 'rollback-incomplete', parked: false, reason: verified?.reason, ownedResources };
      }
    }
    if (agentRecord) {
      // Retained parked role: same zero and quiescence evidence, no write.
      const verified = agentInputs.parkAgentWorker(agentRecord);
      if (verified?.ok !== true) {
        log(
          `rollback-incomplete: ${input.reason}; ${verified?.reason ?? 'agent_worker_park_failed'}; ${JSON.stringify(ownedResources)}`,
        );
        return { ok: false, id: 'rollback-incomplete', parked: false, reason: verified?.reason, ownedResources };
      }
    }
    log(`startup-parked: ${input.reason}; ${namespace}`);
    return { ok: true, id: 'startup-parked', parked: true, ownedResources };
  }
  let park;
  try {
    park = parkSelectedEnvironment({
      owner: input.owner,
      sessionRoot: environmentSessionRoot(input.registryRoot),
      signal: input.signal,
      processDeps: {
        pidAlive: input.pidAlive ?? pidAlive,
        readStartTicks:
          input.readStartTicks ?? ((pid) => readProcessStartTicks(pid)),
        sleep: input.ownedProcessPoll ?? waitOwnedProcessExitPoll,
      },
      scaleRole:
        input.scaleRole ??
        ((ns, role) => scaleDevSlotWorkloads(ns, spawnSync, [role])),
      readDesiredReplicas:
        input.readDesiredReplicas ?? ((ns) => readDevSlotDesiredReplicas(ns)),
      portOccupied:
        input.portOccupied ?? ((ports) => observeOwnedLoopbackPortsSync(ports)),
      ...agentInputs,
      ...apiInputs,
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    log(
      `rollback-incomplete: ${input.reason}; ${message}; ${JSON.stringify(ownedResources)}`,
    );
    return {
      ok: false,
      id: 'rollback-incomplete',
      parked: false,
      ownedResources,
    };
  }
  if (!park?.ok || park.released !== true) {
    log(
      `rollback-incomplete: ${input.reason}; ${park?.reason ?? 'park failed'}; ${JSON.stringify({ ...ownedResources, scaledRoles: park?.scaledRoles ?? [] })}`,
    );
    return {
      ok: false,
      id: 'rollback-incomplete',
      parked: false,
      reason: park?.reason,
      ownedResources,
    };
  }
  const desired = (
    input.readDesiredReplicas ?? ((ns) => readDevSlotDesiredReplicas(ns))
  )(namespace);
  const leftover = desiredLeftoverRoles(desired, agentRecord, apiRecord);
  if (leftover.length > 0) {
    log(
      `rollback-incomplete: ${input.reason}; replicas still desired; ${JSON.stringify({ ...ownedResources, leftover })}`,
    );
    return {
      ok: false,
      id: 'rollback-incomplete',
      parked: false,
      ownedResources: { ...ownedResources, leftover },
    };
  }
  log(`startup-parked: ${input.reason}; ${namespace}`);
  return { ok: true, id: 'startup-parked', parked: true, ownedResources };
}

export function readDevSlotDesiredReplicas(namespace, spawnFn = spawnSync) {
  if (!SLOT_NAMESPACE.test(namespace)) {
    throw new Error(`refusing to read workloads in ${namespace}`);
  }
  const desired = {};
  for (const role of SLOT_WORKLOADS) {
    const result = spawnFn(
      'kubectl',
      [
        '--context',
        'kind-offscreen-dev',
        '-n',
        namespace,
        'get',
        'deploy',
        role,
        '-o',
        'jsonpath={.spec.replicas}',
      ],
      { encoding: 'utf8' },
    );
    if (result.status !== 0) {
      throw new Error(
        result.stderr || `replica read failed for ${namespace}/${role}`,
      );
    }
    desired[role] = Number(String(result.stdout).trim());
  }
  // Inventory of the optional role: reported only when the resource exists, so
  // an unexpected seventh resource is visible and a missing known one is not.
  const optional = spawnFn(
    'kubectl',
    [
      '--context',
      'kind-offscreen-dev',
      '-n',
      namespace,
      'get',
      'deploy',
      'agent-worker',
      '--ignore-not-found',
      '-o',
      'jsonpath={.spec.replicas}',
    ],
    { encoding: 'utf8' },
  );
  if (optional.status !== 0) {
    throw new Error(
      optional.stderr || `replica read failed for ${namespace}/agent-worker`,
    );
  }
  const optionalText = String(optional.stdout).trim();
  if (optionalText !== '') desired['agent-worker'] = Number(optionalText);
  // API foundation inventory: same rule; an unreadable or non-numeric value is
  // unknown and never counts as zero (desiredLeftoverRoles).
  const api = spawnFn(
    'kubectl',
    [
      '--context',
      'kind-offscreen-dev',
      '-n',
      namespace,
      'get',
      'deploy',
      'api-foundation',
      '--ignore-not-found',
      '-o',
      'jsonpath={.spec.replicas}',
    ],
    { encoding: 'utf8' },
  );
  if (api.status !== 0) {
    throw new Error(
      api.stderr || `replica read failed for ${namespace}/api-foundation`,
    );
  }
  const apiText = String(api.stdout).trim();
  if (apiText !== '') desired['api-foundation'] = Number(apiText);
  return desired;
}

/**
 * Start the owned game-web port-forward only after the backend is usable.
 * Restart it while the Tilt session remains active. A foreign listener or a
 * PID whose start time does not match the record stops the supervisor.
 * @param {{
 *   sessionActive: () => boolean,
 *   backendReady: () => Promise<boolean> | boolean,
 *   portOccupied: () => Promise<PortObservation> | PortObservation,
 *   spawnForward: () => { pid: number | null, onExit: (cb: (code: number | null) => void) => void },
 *   readStartTicks: (pid: number) => string | null,
 *   recordForward: (record: { pid: number, processStartTicks: string | null }) => void,
 *   sleep?: (ms: number) => Promise<void>,
 *   maxAttempts?: number,
 * }} input
 */
export async function superviseOwnedWebPortForward(input) {
  const sleep =
    input.sleep ?? ((ms) => new Promise((resolve) => setTimeout(resolve, ms)));
  const maxAttempts = input.maxAttempts ?? 8;
  for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
    if (!input.sessionActive()) {
      return { ok: true, reason: 'cancelled', attempts: attempt };
    }
    if (!(await input.backendReady())) {
      await sleep(Math.min(1_000, 50 * (attempt + 1)));
      continue;
    }
    if (!input.startOwnedForward) {
      let seen = 'unknown';
      try {
        seen = classifyPortObservation(await input.portOccupied());
      } catch {
        seen = 'unknown';
      }
      if (seen !== 'free') {
        return {
          ok: false,
          reason: seen === 'occupied' ? 'foreign_port' : 'port_unverified',
          attempts: attempt,
        };
      }
    }
    if (input.startOwnedForward) {
      // v2: one awaited transaction (lock, reread, intent, spawn, publish).
      const started = await input.startOwnedForward({ attempt });
      if (started.state === 'busy') {
        return { ok: false, reason: 'slot_busy', attempts: attempt };
      }
      if (started.state === 'cancelled') {
        return { ok: true, reason: 'cancelled', attempts: attempt };
      }
      if (started.state === 'refused') {
        return {
          ok: false,
          reason: started.reason ?? 'refused',
          attempts: attempt,
        };
      }
      if (started.state === 'no-child') {
        await sleep(Math.min(1_000, 50 * (attempt + 1)));
        continue;
      }
      const forwarded = started.child;
      const exitCode = await new Promise((resolve) =>
        forwarded.onExit(resolve),
      );
      if (!input.sessionActive()) {
        return {
          ok: true,
          reason: 'session_stopped',
          attempts: attempt + 1,
          pid: forwarded.pid,
          code: exitCode,
        };
      }
      await sleep(Math.min(1_000, 50 * (attempt + 1)));
      continue;
    }
    const child = input.spawnForward();
    if (!child.pid) {
      await sleep(Math.min(1_000, 50 * (attempt + 1)));
      continue;
    }
    const processStartTicks = input.readStartTicks(child.pid);
    if (!processStartTicks) {
      return {
        ok: false,
        reason: 'start_time_mismatch',
        attempts: attempt,
        pid: child.pid,
      };
    }
    input.recordForward({ pid: child.pid, processStartTicks });
    const code = await new Promise((resolve) => child.onExit(resolve));
    if (!input.sessionActive()) {
      return {
        ok: true,
        reason: 'session_stopped',
        attempts: attempt + 1,
        pid: child.pid,
        code,
      };
    }
    await sleep(Math.min(1_000, 50 * (attempt + 1)));
  }
  if (!input.sessionActive()) {
    return { ok: true, reason: 'cancelled', attempts: maxAttempts };
  }
  return { ok: false, reason: 'retries_exhausted', attempts: maxAttempts };
}

/** @typedef {'busy-retry' | 'stop' | 'missing-platform'} DevOperatorNextAction */

const DEV_OPERATOR_BUSY_RETRY_IDS = Object.freeze(
  new Set(['slot-operation-busy']),
);
const DEV_OPERATOR_STOP_IDS = Object.freeze(
  new Set(['session-active', 'foreign-game-port', 'foreign-tilt-port']),
);
const DEV_OPERATOR_MISSING_PLATFORM_IDS = Object.freeze(
  new Set([...DEV_LAUNCH_HOST_REFUSAL_IDS, 'missing-tilt', 'helm-missing']),
);

/**
 * @param {string | null | undefined} refusalId
 * @returns {DevOperatorNextAction}
 */
export function resolveDevOperatorNextAction(refusalId) {
  if (refusalId && DEV_OPERATOR_BUSY_RETRY_IDS.has(refusalId)) {
    return 'busy-retry';
  }
  if (refusalId && DEV_OPERATOR_STOP_IDS.has(refusalId)) {
    return 'stop';
  }
  if (refusalId && DEV_OPERATOR_MISSING_PLATFORM_IDS.has(refusalId)) {
    return 'missing-platform';
  }
  if (refusalId?.startsWith('slot-')) {
    return 'missing-platform';
  }
  if (refusalId?.startsWith('resource-')) {
    return 'stop';
  }
  return 'missing-platform';
}

/**
 * One bounded operator line: selected slot, failing phase, and next action.
 *
 * @param {{
 *   slotId: string,
 *   phase: string,
 *   nextAction?: DevOperatorNextAction | null,
 * }} input
 */
export function formatDevOperatorSummaryLine(input) {
  const parts = [`slot ${input.slotId}`, `phase=${input.phase}`];
  if (input.nextAction) {
    parts.push(`next=${input.nextAction}`);
  }
  return parts.join(' ');
}

/** @typedef {{ id: string, message: string }} DevRefusal */
/** @typedef {{ game: 'free'|'owned'|'foreign', tilt: 'free'|'owned'|'foreign' }} DevPorts */
/** @typedef {Record<string, boolean | undefined>} ReadinessMap */

/**
 * @returns {string}
 */
export function devWorktreeRegistryRoot() {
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
 * @param {{
 *   preflightOk: boolean,
 *   preflightRefusals: DevRefusal[],
 *   tiltOnPath: boolean,
 *   ports: DevPorts,
 *   readiness: ReadinessMap,
 *   gamePort?: number,
 *   tiltPort?: number,
 * }} input
 * @returns {{ ok: boolean, urls: ReturnType<typeof buildReadyUrls> | null, refusals: DevRefusal[] }}
 */
export function assessDevLaunch(input) {
  const gamePort = input.gamePort ?? GAME_PORT;
  const tiltPort = input.tiltPort ?? TILT_PORT;
  /** @type {DevRefusal[]} */
  const refusals = [];

  if (!input.preflightOk) {
    refusals.push(...input.preflightRefusals);
  }

  if (!input.tiltOnPath) {
    refusals.push({
      id: 'missing-tilt',
      message: 'Required command not found: tilt.',
    });
  }

  if (input.ports.game === 'foreign') {
    refusals.push({
      id: 'foreign-game-port',
      message: `${LOOPBACK}:${gamePort} is in use by a non-owned listener.`,
    });
  }
  if (input.ports.tilt === 'foreign') {
    refusals.push({
      id: 'foreign-tilt-port',
      message: `${LOOPBACK}:${tiltPort} is in use by a non-owned listener.`,
    });
  }

  for (const name of LAB_RESOURCES) {
    const ready = input.readiness[name];
    if (ready !== true) {
      const id =
        ready === undefined
          ? `resource-missing-${name}`
          : `resource-not-ready-${name}`;
      const verb = ready === undefined ? 'missing' : 'not ready';
      refusals.push({
        id,
        message: `Deployment ${name} is ${verb}.`,
      });
    }
  }

  const portsOk =
    (input.ports.game === 'free' || input.ports.game === 'owned') &&
    (input.ports.tilt === 'free' || input.ports.tilt === 'owned');

  const allReady = LAB_RESOURCES.every(
    (name) => input.readiness[name] === true,
  );

  const launchOk =
    input.preflightOk &&
    input.tiltOnPath &&
    portsOk &&
    input.ports.game !== 'foreign' &&
    input.ports.tilt !== 'foreign' &&
    allReady;

  return {
    ok: launchOk,
    urls: launchOk ? buildReadyUrls(gamePort, tiltPort) : null,
    refusals,
  };
}

/**
 * @param {{ game: string, control: string, tilt: string }} urls
 * @returns {string[]}
 */
export function formatReadyLines(urls) {
  return [
    `Game: ${urls.game}`,
    `Control: ${urls.control}`,
    `Tilt UI: ${urls.tilt}`,
  ];
}

/**
 * URL announcement waits on maybeAnnounce: the live CLI polls deployment readiness
 * and only prints lines when assessDevLaunch returns non-null urls.
 *
 * @param {{ urls?: { game: string, control: string, tilt: string } | null } | unknown} assessment
 * @param {string | null} [slotId]
 * @returns {string[]}
 */
export function maybeAnnounce(assessment, slotId = null) {
  if (
    !assessment ||
    typeof assessment !== 'object' ||
    Array.isArray(assessment)
  ) {
    return [];
  }
  if (!('urls' in assessment) || assessment.urls == null) {
    return [];
  }
  const urlLines = formatReadyLines(assessment.urls);
  if (!slotId) {
    return urlLines;
  }
  return [
    formatDevOperatorSummaryLine({
      slotId,
      phase: 'ready',
      nextAction: null,
    }),
    ...urlLines,
  ];
}

function commandOnPath(name) {
  const probe = process.platform === 'win32' ? 'where' : 'which';
  const r = spawnSync(probe, [name], { encoding: 'utf8' });
  return r.status === 0;
}

/**
 * Loopback port observation. `true` = a connect succeeded (occupied), `false`
 * = ECONNREFUSED alone (positively free), `'unknown'` = timeout, any other
 * error, subprocess failure or anything unrecognised. Only a strict `false`
 * is proof that a port is free; every unsafe admission or release refuses on
 * anything else, including a missing probe.
 *
 * @typedef {true | false | 'unknown'} PortObservation
 */
export const PORT_OBSERVATION_UNKNOWN = 'unknown';
const SYNC_PROBE_EXIT_FREE = 10;

/** @param {unknown} value @returns {'occupied' | 'free' | 'unknown'} */
export function classifyPortObservation(value) {
  if (value === true) return 'occupied';
  if (value === false) return 'free';
  return 'unknown';
}

/**
 * @param {number} port
 * @param {typeof spawnSync} [run]
 * @returns {PortObservation}
 */
export function probeLoopbackPortOccupiedSync(port, run = spawnSync) {
  let probe;
  try {
    probe = run(
      process.execPath,
      [
        '-e',
        `
    const net = require('node:net');
    const socket = net.connect({ host: '127.0.0.1', port: ${Number(port)}, timeout: 200 });
    socket.on('connect', () => { socket.destroy(); process.exit(0); });
    socket.on('timeout', () => { socket.destroy(); process.exit(1); });
    socket.on('error', (error) => process.exit(error && error.code === 'ECONNREFUSED' ? ${SYNC_PROBE_EXIT_FREE} : 1));
  `,
      ],
      { stdio: 'ignore', timeout: 5_000 },
    );
  } catch {
    return PORT_OBSERVATION_UNKNOWN;
  }
  if (!probe || probe.error || probe.signal) return PORT_OBSERVATION_UNKNOWN;
  if (probe.status === 0) return true;
  if (probe.status === SYNC_PROBE_EXIT_FREE) return false;
  return PORT_OBSERVATION_UNKNOWN;
}

/**
 * Observe both owned loopback ports. `false` only when both are positively
 * free; `true` when either is occupied; otherwise unknown.
 *
 * @param {{ game: number, tilt: number }} ports
 * @param {(port: number) => unknown} [probe]
 * @returns {PortObservation}
 */
export function observeOwnedLoopbackPortsSync(
  ports,
  probe = probeLoopbackPortOccupiedSync,
) {
  let unknown = false;
  for (const port of [ports?.game, ports?.tilt]) {
    let seen = 'unknown';
    try {
      seen = Number.isInteger(port) ? classifyPortObservation(probe(port)) : 'unknown';
    } catch {
      seen = 'unknown';
    }
    if (seen === 'occupied') return true;
    if (seen !== 'free') unknown = true;
  }
  return unknown ? PORT_OBSERVATION_UNKNOWN : false;
}

/**
 * @param {string} host
 * @param {number} port
 * @returns {Promise<PortObservation>}
 */
export function probeLoopbackPortOccupied(host, port) {
  return new Promise((resolve) => {
    const socket = createConnection({ host, port, timeout: 500 }, () => {
      socket.destroy();
      resolve(true);
    });
    socket.on('error', (error) => {
      socket.destroy();
      resolve(error?.code === 'ECONNREFUSED' ? false : PORT_OBSERVATION_UNKNOWN);
    });
    socket.on('timeout', () => {
      socket.destroy();
      resolve(PORT_OBSERVATION_UNKNOWN);
    });
  });
}

/**
 * Safe async observation: a missing, throwing or rejecting probe is unknown.
 *
 * @param {((host: string, port: number) => unknown) | undefined} probe
 * @param {number} port
 * @returns {Promise<'occupied' | 'free' | 'unknown'>}
 */
async function observeLoopbackPort(probe, port) {
  if (typeof probe !== 'function') return 'unknown';
  try {
    return classifyPortObservation(await probe(LOOPBACK, port));
  } catch {
    return 'unknown';
  }
}

function pidAlive(pid) {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

/**
 * @param {DevRefusal[]} refusals
 * @param {(code: number) => never | void} [exitFn]
 * @param {{ slotId?: string | null, phase?: string | null }} [operator]
 */
function refuseAndExit(
  refusals,
  exitFn = (code) => process.exit(code),
  operator = null,
) {
  if (operator?.slotId) {
    const primary = refusals[0];
    console.error(
      formatDevOperatorSummaryLine({
        slotId: operator.slotId,
        phase: operator.phase ?? primary?.id ?? 'refused',
        nextAction: resolveDevOperatorNextAction(primary?.id),
      }),
    );
  }
  for (const refusal of refusals) {
    console.error(refusal.message);
  }
  finishStartupTiming(
    `refused:${refusals.map((refusal) => refusal.id).join(',')}`,
  );
  exitFn(1);
}

function sleep(ms) {
  return new Promise((resolve) => {
    setTimeout(resolve, ms);
  });
}

/** @typedef {import('../domain/dev-worktree-registry.mjs').DevWorktreeOwnerRecord} DevWorktreeOwnerRecord */

/** @type {Map<string, Promise<ReturnType<typeof rollbackFailedOwnedStartup>>>} */
const slotOwnedCleanupInFlight = new Map();

/**
 * One idempotent park/rollback per slot while stop and launcher races.
 *
 * @template T
 * @param {string} slotId
 * @param {() => T | Promise<T>} run
 * @returns {Promise<T>}
 */
function ensureSerializedSlotOwnedCleanup(slotId, run) {
  const existing = slotOwnedCleanupInFlight.get(slotId);
  if (existing) return /** @type {Promise<T>} */ (existing);
  const promise = Promise.resolve()
    .then(run)
    .finally(() => {
      if (slotOwnedCleanupInFlight.get(slotId) === promise) {
        slotOwnedCleanupInFlight.delete(slotId);
      }
    });
  slotOwnedCleanupInFlight.set(slotId, promise);
  return promise;
}

/**
 * @param {{
 *   worktree: string,
 *   owner: DevWorktreeOwnerRecord,
 *   registryRoot: string,
 *   reason: string,
 *   workloadsTouched: boolean,
 *   sessionRecord?: Record<string, unknown> | null,
 *   ephemeralChildren?: ReadonlyArray<{
 *     pid: number,
 *     processStartTicks?: string | null,
 *   }>,
 *   deps?: RunDevTiltLaunchDeps,
 * }} input
 */
function runOwnedEnvironmentParkOperation(input, slotLockHandle = null) {
  const deps = input.deps ?? {};
  const incomplete = (reason) => {
    (deps.log ?? ((line) => console.error(line)))(
      `rollback-incomplete: ${input.reason}; ${reason}; ${JSON.stringify({ slotId: input.owner.slotId, namespace: input.owner.namespace })}`,
    );
    return { ok: false, id: 'rollback-incomplete', parked: false, reason };
  };
  if (deps.owner) {
    // Reload under the lock: pending custody and the launch incarnation are
    // fences, the caller's session snapshot is not authority.
    const latest = readEnvironmentSessionState(
      environmentSessionRoot(input.registryRoot),
      input.owner.slotId,
    );
    if (latest.state === 'unreadable' || latest.state === 'corrupt') {
      return incomplete(latest.reason);
    }
    if (latest.state === 'present' && latest.pending) {
      return incomplete('pending-spawn');
    }
    // Fresh owner under the lock (EXECUTION 3); the selection is not authority.
    // A missing or unreadable registry is never replaced by the injected
    // owner: the v2 rollback path requires matching registry custody.
    let registryOwner = null;
    try {
      registryOwner =
        readExistingRegistryV2(input.registryRoot).environmentsById?.[
          input.owner.slotId
        ] ?? null;
    } catch (error) {
      if (isAllocatorRefusal(error) && error.id === 'registry-missing') {
        return incomplete('registry-missing');
      }
      return incomplete('owner-unreadable');
    }
    if (
      !registryOwner ||
      registryOwner.slotId !== input.owner.slotId ||
      registryOwner.namespace !== input.owner.namespace ||
      registryOwner.ports?.game !== input.owner.ports?.game ||
      registryOwner.ports?.tilt !== input.owner.ports?.tilt ||
      registryOwner.worktreePath !== input.worktree
    ) {
      return incomplete('owner-mismatch');
    }
    input = { ...input, owner: registryOwner };
    const expected = input.expectedIncarnation ?? null;
    if (expected) {
      const s = latest.state === 'present' ? latest.session : null;
      if (
        !s ||
        s.pid !== expected.pid ||
        s.processStartTicks !== expected.processStartTicks ||
        s.startedAt !== expected.startedAt
      ) {
        return incomplete('incarnation-mismatch');
      }
    }
    input = {
      ...input,
      sessionRecord: latest.state === 'present' ? latest.session : null,
    };
  }
  const slotLock = slotLockHandle ?? input.slotLock ?? null;
  const agentInputs = buildAgentParkInputs({
    registryRoot: input.registryRoot,
    owner: input.owner,
    slotLock,
    deps,
  });
  const apiInputs = buildApiParkInputs({
    registryRoot: input.registryRoot,
    owner: input.owner,
    slotLock,
    deps,
  });
  const readStart =
    deps.readStartTicks ?? ((pid) => readProcessStartTicks(pid));
  const sessionRoot = environmentSessionRoot(input.registryRoot);
  const environmentSession = deps.owner
    ? (input.sessionRecord ??
      readEnvironmentSession(sessionRoot, input.owner.slotId))
    : null;
  void slotLock;
  if (
    deps.owner &&
    environmentSession &&
    environmentSession.slotId === input.owner.slotId
  ) {
    const park = parkSelectedEnvironment({
      owner: { ...input.owner, worktreePath: input.worktree },
      sessionRoot,
      session: environmentSession,
      signal: deps.signal,
      processDeps: {
        pidAlive: deps.pidAlive ?? pidAlive,
        readStartTicks: readStart,
        sleep: deps.ownedProcessPoll ?? waitOwnedProcessExitPoll,
      },
      scaleRole:
        deps.scaleRole ??
        ((namespace, role) =>
          scaleDevSlotWorkloads(namespace, spawnSync, [role])),
      readDesiredReplicas:
        deps.readDesiredReplicas ?? ((ns) => readDevSlotDesiredReplicas(ns)),
      // Production default: both owned loopback ports must be positively free.
      portOccupied:
        deps.portOccupied ?? ((ports) => observeOwnedLoopbackPortsSync(ports)),
      ...agentInputs,
      ...apiInputs,
    });
    const log = deps.log ?? ((line) => console.error(line));
    if (!park?.ok || park.released !== true) {
      log(
        `rollback-incomplete: ${input.reason}; ${park?.reason ?? 'park failed'}; ${JSON.stringify(
          {
            slotId: input.owner.slotId,
            namespace: input.owner.namespace,
            scaledRoles: park?.scaledRoles ?? [],
          },
        )}`,
      );
      return {
        ok: false,
        id: 'rollback-incomplete',
        parked: false,
        reason: park?.reason,
      };
    }
    const desired = (
      deps.readDesiredReplicas ?? ((ns) => readDevSlotDesiredReplicas(ns))
    )(input.owner.namespace);
    const leftover = desiredLeftoverRoles(
      desired,
      agentInputs.agentWorkerRecord,
      apiInputs.apiFoundationRecord,
    );
    if (leftover.length > 0) {
      log(
        `rollback-incomplete: ${input.reason}; replicas still desired; ${JSON.stringify({ leftover })}`,
      );
      return {
        ok: false,
        id: 'rollback-incomplete',
        parked: false,
      };
    }
    log(`startup-parked: ${input.reason}; ${input.owner.namespace}`);
    return { ok: true, id: 'startup-parked', parked: true };
  }
  return rollbackFailedOwnedStartup({
    worktree: input.worktree,
    owner: { ...input.owner, worktreePath: input.worktree },
    registryRoot: input.registryRoot,
    reason: input.reason,
    workloadsTouched: input.workloadsTouched,
    ephemeralChildren: input.ephemeralChildren,
    v2: Boolean(deps.owner),
    signal: deps.signal,
    pidAlive: deps.pidAlive ?? pidAlive,
    readStartTicks: readStart,
    scaleRole: deps.scaleRole,
    readDesiredReplicas: deps.readDesiredReplicas,
    log: deps.log,
    slotLock,
    readAgentWorkerRecord: deps.readAgentWorkerRecord,
    agentPark: deps.agentPark,
    agentParkTimeoutMs: deps.agentParkTimeoutMs,
    readApiFoundationRecord: deps.readApiFoundationRecord,
    apiPark: deps.apiPark,
    apiParkTimeoutMs: deps.apiParkTimeoutMs,
    portOccupied: deps.portOccupied,
  });
}

/**
 * @param {Parameters<typeof runOwnedEnvironmentParkOperation>[0]} input
 * @param {{ launcherHoldsOperationLock?: boolean }} [options]
 */
async function settleOwnedEnvironmentPark(input, options = {}) {
  if (!input.workloadsTouched) {
    return { ok: true, id: 'startup-aborted', parked: false };
  }
  return ensureSerializedSlotOwnedCleanup(input.owner.slotId, async () => {
    const runPark = (handle) => runOwnedEnvironmentParkOperation(input, handle);
    if (options.launcherHoldsOperationLock === true) {
      // The held slot handle is passed through; never a boolean.
      return runPark(options.slotLock ?? null);
    }
    try {
      return withSlotEnvironmentOperationLock(
        input.registryRoot,
        input.owner.slotId,
        runPark,
        {
          tryOnly: true,
          lockTimeoutMs: input.deps?.slotOperationLockTimeoutMs ?? 0,
        },
      );
    } catch (error) {
      if (isAllocatorRefusal(error) && error.id === 'slot-operation-busy') {
        // Bounded refusal: never await our own in-flight cleanup.
        (input.deps?.log ?? ((line) => console.error(line)))(
          `rollback-incomplete: ${input.reason}; slot-operation-busy; ${JSON.stringify({ slotId: input.owner.slotId })}`,
        );
        return {
          ok: false,
          id: 'rollback-incomplete',
          parked: false,
          reason: 'slot-operation-busy',
        };
      }
      throw error;
    }
  });
}

/**
 * @typedef {{
 *   worktree?: string,
 *   registryRoot?: string,
 *   allocateDevWorktreeOwner?: (worktreePath: string, registryRoot: string) => DevWorktreeOwnerRecord,
 *   collectDefaultProbes?: typeof collectDefaultProbes,
 *   runStackPreflight?: typeof runStackPreflight,
 *   commandOnPath?: (name: string) => boolean,
 *   probeLoopbackPortOccupied?: typeof probeLoopbackPortOccupied,
 *   spawnFn?: typeof spawn,
 *   collectStartupReadiness?: (namespace: string) => Promise<ReadinessMap>,
 *   exit?: (code: number) => never | void,
 *   exitAfterSession?: boolean,
 *   fingerprintDevImageContext?: typeof fingerprintDevImageContext,
 *   acquireSlotOperationLock?: typeof acquireSlotOperationLock,
 *   slotOperationLockTimeoutMs?: number,
 *   slotOperationLockTryOnly?: boolean,
 *   exposeLaunchCancellation?: (handler: (signal: 'SIGINT' | 'SIGTERM') => void) => void,
 * }} RunDevTiltLaunchDeps */

/**
 * @param {RunDevTiltLaunchDeps} [deps]
 * @returns {Promise<void>}
 */
export async function runDevTiltLaunch(deps = {}) {
  return withStartupTimingScope(() => runScopedDevTiltLaunch(deps));
}

const DEV_CLUSTER = 'kind-offscreen-dev';
const OWNED_CHILD_POLL_ATTEMPTS = 10;

/** Build the exact EXECUTION 1.1 pending record around a base (or absent stub). */
function buildPendingRecord({ base, kind, owner, worktree, startedAt }) {
  const pendingSpawn = {
    format: 1,
    attemptId: randomUUID(),
    kind,
    scope: {
      slotId: owner.slotId,
      namespace: owner.namespace,
      cluster: DEV_CLUSTER,
      checkoutPath: worktree,
      gamePort: owner.ports.game,
      tiltPort: owner.ports.tilt,
    },
    startedAt,
    prior: base ? 'existing' : 'absent',
    child: null,
  };
  if (base) return { ...base, pendingSpawn };
  return {
    pid: null,
    processStartTicks: null,
    forwardPid: null,
    forwardStartTicks: null,
    slotId: owner.slotId,
    namespace: owner.namespace,
    gamePort: owner.ports.game,
    tiltPort: owner.ports.tilt,
    startedAt,
    checkoutPath: worktree,
    parked: false,
    released: false,
    parkIncomplete: true,
    pendingSpawn,
  };
}

/** Best effort: add the captured child identity to the same pending record. */
function recordPendingChild(sessionRoot, pendingRecord, child) {
  const next = {
    ...pendingRecord,
    pendingSpawn: { ...pendingRecord.pendingSpawn, child },
  };
  const written = writeEnvironmentSessionVerified(sessionRoot, next, {
    replacePendingAttemptId: pendingRecord.pendingSpawn.attemptId,
  });
  return written.ok ? next : pendingRecord;
}

/**
 * Remove only this attempt's pending fence: restore the base, or unlink the
 * exact absent-base stub. Returns false (pending retained) on any doubt.
 */
function clearOwnPending(sessionRoot, slotId, attemptId, restore) {
  if (restore) {
    return (
      writeEnvironmentSessionVerified(sessionRoot, restore, {
        replacePendingAttemptId: attemptId,
      }).ok === true
    );
  }
  const current = readEnvironmentSessionState(sessionRoot, slotId);
  if (current.state === 'missing') return true;
  if (
    current.state !== 'present' ||
    !current.pending ||
    current.session.pendingSpawn.attemptId !== attemptId
  ) {
    return false;
  }
  try {
    unlinkSync(environmentSessionPath(sessionRoot, slotId));
  } catch {
    return false;
  }
  return readEnvironmentSessionState(sessionRoot, slotId).state === 'missing';
}

/**
 * Settle exactly the spawned child: positive exit/close, or verified
 * PID+ticks identity signalled TERM then KILL. Never signals a bare PID.
 */
function settleOwnedChild({ identity, exited, signal, processDeps, poll }) {
  if (exited()) return true;
  if (!identity) return false;
  const observe = () => observeProcessIncarnation(identity, processDeps);
  const settled = (state) => state === 'gone' || state === 'reused';
  if (settled(observe().state)) return true;
  for (const sig of ['SIGTERM', 'SIGKILL']) {
    const before = observe();
    if (settled(before.state)) return true;
    if (before.state !== 'owned') return false;
    try {
      signal(identity.pid, sig);
    } catch {
      // verified below
    }
    for (let i = 0; i < OWNED_CHILD_POLL_ATTEMPTS; i += 1) {
      const after = observe();
      if (exited() || settled(after.state)) return true;
      if (after.state === 'unknown') return false;
      poll();
    }
  }
  return false;
}

function describePending(session) {
  const p = session?.pendingSpawn;
  return `slot ${session?.slotId} has a pending ${p?.kind ?? 'unknown'} spawn (attempt ${p?.attemptId ?? 'unknown'}, child identity ${p?.child ? 'known' : 'unknown'}); the session file is preserved and needs explicit separately authorized recovery`;
}

/** Live API handoff dependencies layered over the live agent dependencies. */
async function createLiveApiHandoffDeps(agentDeps, { registryRoot, ownerRecord, slotLock, run, extra }) {
  const registry = await import('../domain/dev-worktree-registry.mjs');
  return {
    ...agentDeps,
    observeNamespaceObject: (namespace) => readApiNamespaceObject({ namespace, run }),
    verifyImage: verifyAdmittedApiImage,
    casApi: (args) =>
      registry.compareAndWriteApiFoundation({ registryRoot, slotId: ownerRecord.slotId, slotLock, ...args }),
    ...(extra ?? {}),
  };
}

/** @param {RunDevTiltLaunchDeps} deps */
async function runScopedDevTiltLaunch(deps) {
  const writeVerified = deps.writeSessionVerified ?? writeEnvironmentSessionVerified;
  const worktree = deps.worktree ?? REPO_ROOT;
  const registryRoot = deps.registryRoot ?? devWorktreeRegistryRoot();
  const allocate = deps.allocateDevWorktreeOwner ?? allocateDevWorktreeOwner;
  const collectProbes = deps.collectDefaultProbes ?? collectDefaultProbes;
  const runPreflight = deps.runStackPreflight ?? runStackPreflight;
  const onPath = deps.commandOnPath ?? commandOnPath;
  const probeOccupied =
    deps.probeLoopbackPortOccupied ?? probeLoopbackPortOccupied;
  const spawnFn = deps.spawnFn ?? spawn;
  const runKubectl =
    deps.execKubectl ??
    ((args) => spawnSync('kubectl', args, { encoding: 'utf8' }));
  const observeSlotReadiness =
    deps.collectSelectedSlotReadiness ?? collectSelectedSlotReadiness;
  const exitFn = deps.exit ?? ((code) => process.exit(code));
  const reconcile = deps.reconcileDevSlot ?? reconcileOwnedDevSlot;

  // Read-only launch admission: host facts, owner, ports, then reconcile.
  beginStartupTiming(join(worktree, '.offscreen', 'dev-startup-timing.json'));
  const probes = await timePhase('preflight', null, () => collectProbes());
  const preflight = runPreflight(probes);
  const processDeps = {
    pidAlive: deps.pidAlive ?? pidAlive,
    readStartTicks:
      deps.readStartTicks ?? ((pid) => readProcessStartTicks(pid)),
  };

  /** @type {DevRefusal[]} */
  const admissionRefusals = [...collectDevLaunchHostRefusals(preflight)];

  const helmProbe =
    deps.assertHelmAvailable ??
    (async () => {
      const { spawnSync } = await import('node:child_process');
      const { assertHelmAvailable } =
        await import('../../../../infra/workloads/render.mjs');
      const run = deps.helmRun ?? deps.runCommand ?? spawnSync;
      return assertHelmAvailable({ run });
    });
  try {
    await helmProbe();
  } catch (error) {
    admissionRefusals.push({
      id: 'helm-missing',
      message: error instanceof Error ? error.message : 'helm is not available',
    });
  }

  if (!onPath('tilt')) {
    admissionRefusals.push({
      id: 'missing-tilt',
      message: 'Required command not found: tilt.',
    });
  }

  /** @type {DevWorktreeOwnerRecord | undefined} */
  let ownerRecord = deps.owner;
  if (!ownerRecord) {
    try {
      ownerRecord = allocate(worktree, registryRoot);
    } catch (error) {
      if (isAllocatorRefusal(error)) {
        refuseAndExit([{ id: error.id, message: error.message }], exitFn);
        return;
      }
      throw error;
    }
  }

  if (admissionRefusals.length > 0) {
    refuseAndExit(admissionRefusals, exitFn, {
      slotId: ownerRecord.slotId,
      phase: 'admission',
    });
    return;
  }

  const acquireSlotLock =
    deps.acquireSlotOperationLock ?? acquireSlotOperationLock;
  /** @type {{ release: () => void } | null} */
  let slotOperationLock = null;
  const releaseSlotOperationLock = () => {
    if (slotOperationLock) {
      slotOperationLock.release();
      slotOperationLock = null;
    }
  };
  try {
    slotOperationLock = acquireSlotLock({
      registryRoot,
      slotId: ownerRecord.slotId,
      lockTimeoutMs: deps.slotOperationLockTimeoutMs ?? 0,
      tryOnly: deps.slotOperationLockTryOnly ?? true,
    });
  } catch (error) {
    if (isAllocatorRefusal(error)) {
      refuseAndExit([{ id: error.id, message: error.message }], exitFn, {
        slotId: ownerRecord.slotId,
        phase: 'lock',
      });
      return;
    }
    throw error;
  }

  try {
    let session;
    try {
      session = deps.owner
        ? readEnvironmentSession(
            environmentSessionRoot(registryRoot),
            ownerRecord.slotId,
          )
        : readDevSession(worktree);
    } catch (error) {
      if (!isAllocatorRefusal(error)) throw error;
      refuseAndExit([{ id: error.id, message: error.message }], exitFn, {
        slotId: ownerRecord.slotId,
        phase: 'session',
      });
      return;
    }
    if (deps.owner && hasPendingSpawn(session)) {
      // Fresh launcher: refuse before reconcile, spawn, signal or write.
      refuseAndExit(
        [
          {
            id: 'pending-spawn',
            message: `Cannot launch: ${describePending(session)}.`,
          },
        ],
        exitFn,
        { slotId: ownerRecord.slotId, phase: 'session' },
      );
      return;
    }

    const activeOwnership = session
      ? assessOwnedProcess(session, processDeps)
      : { owned: false };
    if (activeOwnership.owned) {
      refuseAndExit(
        [
          {
            id: 'session-active',
            message:
              'An owned dev session is already running. Stop it with pnpm dev:stop, then run pnpm dev again.',
          },
        ],
        exitFn,
        { slotId: ownerRecord.slotId, phase: 'session' },
      );
      return;
    }

    const portRefusals = await collectDevLaunchPortRefusals({
      gamePort: ownerRecord.ports.game,
      tiltPort: ownerRecord.ports.tilt,
      session,
      probeOccupied,
      processDeps,
    });
    if (portRefusals.length > 0) {
      refuseAndExit(portRefusals, exitFn, {
        slotId: ownerRecord.slotId,
        phase: 'ports',
      });
      return;
    }

    const gamePort = ownerRecord.ports.game;
    const tiltPort = ownerRecord.ports.tilt;
    let workloadsTouched = false;
    let launchCancelled = false;
    /** @type {string | null} */
    let cancelReason = null;
    /** @type {import('node:child_process').ChildProcess | null} */
    let tiltChild = null;
    /** @type {Record<string, unknown> | null} */
    let activeSessionRecord = null;
    /** @type {{ pid: number, processStartTicks: string, startedAt: string } | null} */
    let launchIncarnation = null;
    let reconcileInFlight = false;
    let launchCleanupSettled = false;
    let tiltExitHandled = false;
    let announced = false;
    /** @type {ReturnType<typeof setInterval> | undefined} */
    let pollTimer;

    const stopPolling = () => {
      if (pollTimer) clearInterval(pollTimer);
    };

    const readStart =
      deps.readStartTicks ?? ((pid) => readProcessStartTicks(pid));

    /** @type {{ pid: number, processStartTicks: string } | null} */
    let capturedTiltIdentity = null;
    const ephemeralLaunchChildren = () => {
      if (deps.owner) return capturedTiltIdentity ? [capturedTiltIdentity] : [];
      if (!tiltChild?.pid) return [];
      return [
        {
          pid: tiltChild.pid,
          processStartTicks: readStart(tiltChild.pid),
        },
      ];
    };

    const parkInput = (reason) => ({
      worktree,
      owner: ownerRecord,
      registryRoot,
      reason,
      workloadsTouched,
      sessionRecord: activeSessionRecord,
      expectedIncarnation: launchIncarnation,
      ephemeralChildren: ephemeralLaunchChildren(),
      deps,
    });

    /** @type {(() => void) | undefined} */
    let onSigint;
    /** @type {(() => void) | undefined} */
    let onSigterm;
    let launchSignalsInstalled = false;
    const removeLaunchSignalHandlers = () => {
      if (!launchSignalsInstalled) return;
      launchSignalsInstalled = false;
      if (onSigint) process.removeListener('SIGINT', onSigint);
      if (onSigterm) process.removeListener('SIGTERM', onSigterm);
    };

    const settleLaunchCleanup = async (reason, exitCode) => {
      if (launchCleanupSettled) return;
      launchCleanupSettled = true;
      removeLaunchSignalHandlers();
      emitStartupOutcomeBeforeCleanup(reason);
      beginRollbackMonitorSpan(getStartupOperationId());
      const parkResult = await settleOwnedEnvironmentPark(parkInput(reason), {
        launcherHoldsOperationLock: Boolean(slotOperationLock),
        slotLock: slotOperationLock,
      });
      endRollbackMonitorSpan(parkResult?.ok === true);
      releaseSlotOperationLock();
      finishStartupTiming(reason);
      exitFn(parkResult?.ok === false && exitCode === 0 ? 1 : exitCode);
    };

    const cancelLaunch = (reason) => {
      if (launchCancelled) return;
      launchCancelled = true;
      cancelReason = reason;
      stopPolling();
    };

    const onSignal = bindStartupTimingCallback((signal) => {
      cancelLaunch(`signal:${signal}`);
      // While reconcile is awaited the serial continuation owns cleanup after
      // the mutator settles; never begin scale concurrently.
      if (reconcileInFlight) return;
      void settleLaunchCleanup(
        `signal:${signal}`,
        signal === 'SIGTERM' ? 143 : 130,
      );
    });
    const installLaunchSignalHandlers = () => {
      if (deps.exitAfterSession || launchSignalsInstalled) return;
      onSigint = () => {
        onSignal('SIGINT');
      };
      onSigterm = () => {
        onSignal('SIGTERM');
      };
      launchSignalsInstalled = true;
      process.on('SIGINT', onSigint);
      process.on('SIGTERM', onSigterm);
    };
    deps.exposeLaunchCancellation?.(onSignal);
    installLaunchSignalHandlers();

    reconcileInFlight = true;
    let slot;
    try {
      slot = await timePhase('reconcile', null, () =>
      reconcile({
        worktree,
        registryRoot,
        owner: ownerRecord,
        launchAdmissionProved: true,
        ...(deps.agentWorkerSelection !== undefined ||
        ownerRecord.agentWorker !== undefined ||
        deps.apiFoundationSelection !== undefined ||
        (ownerRecord.apiFoundation !== undefined && ownerRecord.apiFoundation !== null)
          ? {
              slotLock: slotOperationLock,
              ...(deps.apiFoundationSelection !== undefined
                ? { apiFoundationSelection: deps.apiFoundationSelection }
                : {}),
              ...(deps.agentWorkerSelection !== undefined
                ? { agentWorkerSelection: deps.agentWorkerSelection }
                : {}),
            }
          : {}),
      }),
      );
    } finally {
      reconcileInFlight = false;
    }
    workloadsTouched = Boolean(slot?.workloadsTouched);
    if (launchCancelled) {
      await settleLaunchCleanup(
        cancelReason ?? 'cancelled',
        cancelReason?.startsWith('signal:') ? 130 : 1,
      );
      return;
    }
    if (!slot?.ok || slot.readyForWorkloads !== true) {
      if (
        slot?.pendingRoles?.agentWorker === 'prepare-pending' &&
        slot?.pendingRoles?.apiFoundation === 'prepare-pending' &&
        slotOperationLock
      ) {
        // Proven pre-effect failure of the FIRST paired intent only; the
        // function re-verifies every precondition and otherwise retains custody.
        try {
          const liveAgent =
            deps.agentStartup ??
            (await createLiveAgentDeps({ owner: ownerRecord, registryRoot, slotLock: slotOperationLock, worktree }));
          const rolled = await rollbackFirstPairedIntent(
            { record: ownerRecord },
            await createLiveApiHandoffDeps(liveAgent, {
              registryRoot,
              ownerRecord,
              slotLock: slotOperationLock,
              run: runKubectl,
              extra: deps.apiFoundationStartup,
            }),
          );
          if (rolled?.ok) workloadsTouched = false;
        } catch {
          // custody retained; the park below still refuses unparked pending roles
        }
      }
      if (workloadsTouched) {
        await settleOwnedEnvironmentPark(
          parkInput(
            `Dev slot reconciliation stopped at ${slot?.phase ?? 'startup'}: ${slot?.detail ?? 'not ready'}`,
          ),
          {
            launcherHoldsOperationLock: Boolean(slotOperationLock),
            slotLock: slotOperationLock,
          },
        );
      }
      releaseSlotOperationLock();
      removeLaunchSignalHandlers();
      refuseAndExit(
        [
          {
            id: `slot-${slot?.phase ?? 'startup'}`,
            message: `Dev slot reconciliation stopped at ${slot?.phase ?? 'startup'}: ${slot?.detail ?? 'not ready'}`,
          },
        ],
        exitFn,
        {
          slotId: ownerRecord.slotId,
          phase: slot?.phase ?? 'startup',
        },
      );
      return;
    }

    ownerRecord = deps.owner ?? slot.record ?? ownerRecord;
    if (slot?.workloadsTouched === false) {
      workloadsTouched = false;
    } else if (slot?.workloadsTouched === true) {
      workloadsTouched = true;
    } else if (slot?.ok && slot?.readyForWorkloads === true) {
      workloadsTouched = true;
    }

    const fingerprint =
      deps.fingerprintDevImageContext ?? fingerprintDevImageContext;
    announceDevStartup('▶ ' + ownerRecord.slotId + ' / image fingerprint');
    const fingerprintStarted = performance.now();
    const imageDistribution =
      beginMonitorOperation('dev.images.distribute', {
        parentOperationId: getStartupOperationId(),
      }) ?? null;
    const imageIdentity = fingerprint(worktree, {
      roleFilter: UNION_ROLE_FILTER,
    });
    recordPhase('fingerprint', null, performance.now() - fingerprintStarted, {
      cache: imageIdentity.ok ? 'miss' : 'fail',
    });
    if (imageIdentity.ok) {
      imageDistribution?.finish('success');
    } else {
      imageDistribution?.fail('failure');
    }
    if (launchCancelled) {
      await settleLaunchCleanup(cancelReason ?? 'cancelled', 130);
      return;
    }
    if (!imageIdentity.ok) {
      console.error(`image fingerprint failed: ${imageIdentity.reason}`);
      await settleLaunchCleanup(
        `image fingerprint failed: ${imageIdentity.reason}`,
        1,
      );
      return;
    }
    const baseTiltEnv = {
      ...process.env,
      ...startupTimingChildEnv(),
      OFFSCREEN_DEV_SLOT: ownerRecord.slotId,
      OFFSCREEN_DEV_NAMESPACE: ownerRecord.namespace,
      OFFSCREEN_DEV_GAME_PORT: String(gamePort),
      OFFSCREEN_DEV_TILT_PORT: String(tiltPort),
      OFFSCREEN_IMAGE_FINGERPRINT: imageIdentity.fingerprint,
      // Tilt image checks run while readiness is the open parent phase.
      OFFSCREEN_STARTUP_PHASE_PARENT: 'readiness',
    };

    if (launchCancelled) {
      await settleLaunchCleanup(cancelReason ?? 'cancelled', 130);
      return;
    }
    // Optional agent-worker: custody re-read, capacity and strict namespace
    // refresh run last, immediately before Tilt. Failure never spawns Tilt and
    // leaves the activation-pending record for the park/recovery path.
    let agentHandoff = null;
    if (slot.agentWorker) {
      const agentDeps =
        deps.agentStartup ??
        (await createLiveAgentDeps({
          owner: ownerRecord,
          registryRoot,
          slotLock: slotOperationLock,
          worktree,
        }));
      const prepared = deps.owner
        ? await prepareAgentHandoff({
            agent: agentDeps,
            result: slot.agentWorker,
            slotId: ownerRecord.slotId,
            namespace: ownerRecord.namespace,
            registryRoot,
            sessionRoot: environmentSessionRoot(registryRoot),
            readRecord: deps.readAgentWorkerRecord,
          })
        : { ok: false, id: 'agent-worker-v1', detail: 'agent-worker needs an attached v2 slot' };
      if (!prepared.ok) {
        console.error(`agent-worker handoff refused: ${prepared.id}: ${prepared.detail}`);
        await settleLaunchCleanup(`agent-worker handoff refused: ${prepared.id}`, 1);
        return;
      }
      agentHandoff = { ...prepared, agent: agentDeps };
      if (launchCancelled) {
        await settleLaunchCleanup(cancelReason ?? 'cancelled', 130);
        return;
      }
    }
    // Optional API foundation: after BOTH zero admissions, immediately before
    // Tilt, under the same held slot lock. Failure never spawns Tilt.
    let apiHandoff = null;
    if (slot.apiFoundation) {
      const apiDeps = await createLiveApiHandoffDeps(agentHandoff?.agent, {
        registryRoot,
        ownerRecord,
        slotLock: slotOperationLock,
        run: runKubectl,
        extra: deps.apiFoundationStartup,
      });
      const preparedApi = agentHandoff
        ? await prepareApiHandoff({
            api: apiDeps,
            result: slot.apiFoundation,
            slotId: ownerRecord.slotId,
            namespace: ownerRecord.namespace,
          })
        : { ok: false, id: 'api-foundation-worker', detail: 'API foundation requires the admitted Worker handoff' };
      if (!preparedApi.ok) {
        console.error(`api-foundation handoff refused: ${preparedApi.id}: ${preparedApi.detail}`);
        await settleLaunchCleanup(`api-foundation handoff refused: ${preparedApi.id}`, 1);
        return;
      }
      apiHandoff = { ...preparedApi, api: apiDeps };
      if (launchCancelled) {
        await settleLaunchCleanup(cancelReason ?? 'cancelled', 130);
        return;
      }
    }
    const tiltEnv = buildApiTiltEnv(buildAgentTiltEnv(baseTiltEnv, agentHandoff), apiHandoff);
    announceDevStartup('▶ ' + ownerRecord.slotId + ' / starting Tilt');
    const sessionRoot = environmentSessionRoot(registryRoot);
    const launchStartedAt = new Date().toISOString();
    const ownedPoll = deps.ownedProcessPoll ?? waitOwnedProcessExitPoll;
    const signalFn =
      deps.signal ?? ((childPid, sig) => process.kill(childPid, sig));
    // Durable pre-spawn intent (EXECUTION 1.1): written and read back before
    // the child exists. Failure to persist means zero spawns.
    /** @type {Record<string, any> | null} */
    let pendingRecord = null;
    /** @type {Record<string, any> | null} */
    let priorBase = null;
    if (deps.owner) {
      priorBase = readEnvironmentSession(sessionRoot, ownerRecord.slotId);
      const intent = buildPendingRecord({
        base: priorBase,
        kind: 'tilt',
        owner: ownerRecord,
        worktree,
        startedAt: launchStartedAt,
      });
      const written = writeVerified(sessionRoot, intent);
      if (!written.ok) {
        console.error(`Tilt spawn intent not persisted: ${written.reason}`);
        await settleLaunchCleanup(
          `tilt spawn intent not persisted: ${written.reason}`,
          1,
        );
        return;
      }
      pendingRecord = intent;
    }
    const child = spawnFn(
      'tilt',
      [
        'up',
        '--context',
        'kind-offscreen-dev',
        '--host',
        LOOPBACK,
        '--port',
        String(tiltPort),
      ],
      { cwd: worktree, stdio: 'inherit', env: tiltEnv },
    );
    // Exit observation attached before any asynchronous wait.
    let tiltExitedBeforeSettle = false;
    child.on?.('exit', () => {
      tiltExitedBeforeSettle = true;
    });
    child.on?.('close', () => {
      tiltExitedBeforeSettle = true;
    });
    const childExited = () =>
      tiltExitedBeforeSettle ||
      (child.exitCode !== null && child.exitCode !== undefined);
    // Identity captured once at spawn; never read later to adopt a PID.
    const spawnedPid = child.pid || null;
    const processStartTicks = spawnedPid ? readStart(spawnedPid) : null;
    const childIdentity =
      spawnedPid && processStartTicks
        ? { pid: spawnedPid, processStartTicks }
        : null;
    capturedTiltIdentity = childIdentity;
    if (pendingRecord && childIdentity) {
      pendingRecord = recordPendingChild(sessionRoot, pendingRecord, childIdentity);
    }
    /**
     * Pre-publication abort: settle exactly the spawned child, then remove
     * only this attempt's fence and run ordinary rollback. Any uncertainty
     * retains the durable pending record and reports rollback-incomplete.
     */
    const abortBeforePublication = async (reason, exitCode) => {
      if (!deps.owner) {
        await settleLaunchCleanup(reason, exitCode);
        return;
      }
      const incomplete = (why) => {
        removeLaunchSignalHandlers();
        stopPolling();
        launchCleanupSettled = true;
        (deps.log ?? ((line) => console.error(line)))(
          `rollback-incomplete: ${reason}; ${why}; ${JSON.stringify({ slotId: ownerRecord.slotId, namespace: ownerRecord.namespace, attemptId: pendingRecord?.pendingSpawn?.attemptId ?? null })}`,
        );
        releaseSlotOperationLock();
        finishStartupTiming(reason);
        exitFn(1);
      };
      if (
        spawnedPid &&
        !settleOwnedChild({
          identity: childIdentity,
          exited: childExited,
          signal: signalFn,
          processDeps,
          poll: ownedPoll,
        })
      ) {
        incomplete('child-unsettled');
        return;
      }
      if (pendingRecord) {
        const attemptId = pendingRecord.pendingSpawn.attemptId;
        let restore = null;
        if (priorBase) {
          restore = workloadsTouched
            ? { ...priorBase, parked: false, released: false, parkIncomplete: true }
            : priorBase;
        }
        if (!clearOwnPending(sessionRoot, ownerRecord.slotId, attemptId, restore)) {
          incomplete('pending-not-cleared');
          return;
        }
        pendingRecord = null;
      }
      tiltChild = null;
      capturedTiltIdentity = null;
      await settleLaunchCleanup(reason, exitCode);
    };
    tiltChild = child;

    if (!child.pid) {
      console.error('Failed to start tilt.');
      // Positive spawn failure: no child exists.
      await abortBeforePublication('Failed to start tilt.', 1);
      return;
    }

    if (!processStartTicks) {
      console.error('Failed to read owned tilt process identity.');
      // Never signal or scale on a bare PID; unless exit is positively
      // observed the pending intent stays durable.
      await abortBeforePublication('missing tilt process start ticks', 1);
      return;
    }
    if (childExited()) {
      await abortBeforePublication(
        `tilt exited ${child.exitCode ?? 'unknown'} before session publication`,
        1,
      );
      return;
    }
    const sessionRecord = {
      pid: child.pid,
      processStartTicks,
      forwardPid: null,
      forwardStartTicks: null,
      slotId: ownerRecord.slotId,
      namespace: ownerRecord.namespace,
      gamePort,
      tiltPort,
      startedAt: launchStartedAt,
      ...(agentHandoff ? { agentWorker: agentHandoff.session } : {}),
      ...(apiHandoff ? { apiFoundation: apiHandoff.session } : {}),
    };
    if (deps.owner) {
      const published = {
        ...sessionRecord,
        checkoutPath: worktree,
        parked: false,
        released: false,
      };
      const attemptId = pendingRecord.pendingSpawn.attemptId;
      let publishedOk = false;
      try {
        publishedOk =
          writeVerified(sessionRoot, published, {
            replacePendingAttemptId: attemptId,
          }).ok === true;
      } catch {
        publishedOk = false;
      }
      if (!publishedOk) {
        // Reread: exact published record means the child is represented;
        // exact pending means settle own child; anything else refuses.
        const back = readEnvironmentSessionState(sessionRoot, ownerRecord.slotId);
        if (
          back.state === 'present' &&
          !back.pending &&
          JSON.stringify(back.session) === JSON.stringify(published)
        ) {
          publishedOk = true;
        } else if (
          back.state === 'present' &&
          back.pending &&
          back.session.pendingSpawn.attemptId === attemptId
        ) {
          await abortBeforePublication('session publication failed', 1);
          return;
        } else {
          pendingRecord = null;
          removeLaunchSignalHandlers();
          launchCleanupSettled = true;
          (deps.log ?? ((line) => console.error(line)))(
            `rollback-incomplete: session publication failed; session-${back.state}; ${JSON.stringify({ slotId: ownerRecord.slotId, namespace: ownerRecord.namespace })}`,
          );
          releaseSlotOperationLock();
          finishStartupTiming('session publication failed');
          exitFn(1);
          return;
        }
      }
      pendingRecord = null;
      activeSessionRecord = published;
      launchIncarnation = {
        pid: child.pid,
        processStartTicks,
        startedAt: launchStartedAt,
      };
    } else {
      activeSessionRecord = sessionRecord;
      writeDevSession(worktree, sessionRecord);
    }

    if (deps.exitAfterSession) {
      removeLaunchSignalHandlers();
      releaseSlotOperationLock();
      return;
    }

    const startupWindowMs = deps.startupWindowMs ?? OWNED_STARTUP_WINDOW_MS;
    const startupPollMs = deps.startupPollMs ?? 5_000;
    const pause = deps.sleep ?? sleep;
    const readStartup =
      deps.collectStartupReadiness ??
      ((namespace) =>
        Promise.resolve(
          observeSlotReadiness({
            namespace,
            environmentId: ownerRecord.slotId,
            useRemoteObservations: true,
            observeDeployments: true,
            run: runKubectl,
            spawnFn: deps.spawnFn ?? spawnSync,
            resolveImageIds:
              deps.resolveDevImageConfigIds ?? resolveDevImageConfigIds,
          }).readiness,
        ));
    let agentRecord = agentHandoff?.record ?? null;
    // Baseline (zero-replica) generation until the verified active generation is persisted.
    let agentSession = agentHandoff?.session ?? null;
    const persistAgentSession = (next) => {
      if (deps.owner) {
        const candidate = { ...activeSessionRecord, agentWorker: next };
        writeEnvironmentSession(environmentSessionRoot(registryRoot), candidate);
        activeSessionRecord = candidate;
      } else {
        writeDevSession(worktree, { ...sessionRecord, agentWorker: next });
      }
      sessionRecord.agentWorker = next;
    };
    let apiRecord = apiHandoff?.record ?? null;
    let apiSession = apiHandoff?.session ?? null;
    // Re-read the latest session so a forward publication or the sibling role is never erased.
    const persistApiSession = (next) => {
      if (deps.owner) {
        const read = readEnvironmentSessionState(sessionRoot, ownerRecord.slotId);
        const base =
          read.state === 'present' && !read.pending && incarnationOf(read.session)
            ? read.session
            : null;
        if (!base) throw new Error('session-incarnation-changed');
        const candidate = { ...base, apiFoundation: next };
        writeEnvironmentSession(sessionRoot, candidate);
        activeSessionRecord = candidate;
      } else {
        writeDevSession(worktree, { ...sessionRecord, apiFoundation: next });
      }
      sessionRecord.apiFoundation = next;
    };
    const incarnationOf = (s) =>
      !!s &&
      !!launchIncarnation &&
      s.pid === launchIncarnation.pid &&
      s.processStartTicks === launchIncarnation.processStartTicks &&
      s.startedAt === launchIncarnation.startedAt;
    const readApi = apiHandoff
      ? (deps.collectApiReadiness ??
        (() =>
          evaluateApiReadiness({
            record: apiRecord,
            namespace: ownerRecord.namespace,
            run: runKubectl,
            session: apiSession,
            manifest: apiHandoff.manifestDocument,
            verifyImage: deps.verifyApiImage ?? verifyAdmittedApiImage,
            ownership: observeV2SessionOwnership({
              owner: ownerRecord,
              session: activeSessionRecord,
              processDeps,
              checkout: worktree,
            }),
            slotId: ownerRecord.slotId,
            // The already-held slot handle; never a recursive acquire.
            continuityDeps: { registryRoot, slotLock: slotOperationLock },
          })))
      : null;
    const readAgent = agentHandoff
      ? (deps.collectAgentReadiness ??
        (() =>
          evaluateAgentReadiness({
            record: agentRecord,
            namespace: ownerRecord.namespace,
            run: runKubectl,
            session: agentSession,
            manifest: agentHandoff.manifestDocument,
            ...(deps.verifyAgentImage ? { verifyImage: deps.verifyAgentImage } : {}),
          })))
      : null;
    announceDevStartup('▶ ' + ownerRecord.slotId + ' / waiting for six workloads');
    const readinessStarted = performance.now();
    /** @type {string | null} */
    let startupFailure = null;
    for (
      let elapsed = 0;
      elapsed <= startupWindowMs;
      elapsed += startupPollMs
    ) {
      const during = runPreflight(await collectProbes());
      if (launchCancelled) {
        startupFailure = cancelReason;
        break;
      }
      const exhausted = (during.refusals ?? []).filter(
        (refusal) =>
          refusal.id === 'memory-low' || refusal.id === 'memory-unknown',
      );
      if (exhausted.length > 0) {
        startupFailure = exhausted[0].message;
        break;
      }
      if (child.exitCode !== null && child.exitCode !== undefined) {
        startupFailure = `tilt exited ${child.exitCode} before the six workloads were ready`;
        break;
      }
      const readiness = await readStartup(ownerRecord.namespace);
      if (launchCancelled) {
        startupFailure = cancelReason;
        break;
      }
      const assessment = assessDevLaunch({
        preflightOk: true,
        preflightRefusals: [],
        tiltOnPath: true,
        ports: { game: 'owned', tilt: 'owned' },
        readiness,
        gamePort,
        tiltPort,
      });
      const agentStatus = readAgent ? await readAgent() : null;
      const apiStatus = readApi ? await readApi() : null;
      if (assessment.ok && (!agentStatus || agentStatus.ok) && (!apiStatus || apiStatus.ready === true)) {
        if (agentStatus) {
          // Persist the verified ACTIVE generation, then activate, under the held slot lock.
          const activated = completeAgentActivation({
            agent: agentHandoff.agent,
            record: agentRecord,
            session: agentSession,
            activeGeneration: agentStatus.generation,
            persistSession: persistAgentSession,
          });
          if (!activated.ok) {
            startupFailure = activated.detail;
            break;
          }
          agentRecord = activated.record;
          agentSession = activated.session;
        }
        if (apiStatus) {
          // Persisted same-incarnation session generation first, then the active CAS.
          const activatedApi = completeApiActivation({
            api: apiHandoff.api,
            record: apiRecord,
            session: apiSession,
            classification: apiStatus.runtime,
            continuity: apiStatus.continuity,
            persistSession: persistApiSession,
          });
          if (!activatedApi.ok) {
            startupFailure = activatedApi.detail;
            break;
          }
          apiRecord = activatedApi.record;
          apiSession = activatedApi.session;
        }
        startupFailure = null;
        recordPhase('readiness', null, performance.now() - readinessStarted);
        finishStartupTiming('six-roles-ready');
        break;
      }
      const waiting = [
        ...assessment.refusals.map((refusal) => refusal.id),
        ...(agentStatus && !agentStatus.ok ? [`agent-worker:${agentStatus.state}`] : []),
        ...(apiStatus && apiStatus.ready !== true ? [`api-foundation:${apiStatus.runtime?.state ?? 'unknown'}`] : []),
      ];
      announceDevStartup('… ' + ownerRecord.slotId + ' / waiting: ' + waiting.join(', '));
      if (elapsed === startupWindowMs) {
        const missing = waiting.join(',');
        startupFailure = `startup window elapsed before six workloads were ready (${missing})`;
        break;
      }
      await pause(startupPollMs);
    }
    if (startupFailure) {
      recordPhase('readiness', null, performance.now() - readinessStarted);
      if (launchCancelled) {
        await settleLaunchCleanup(startupFailure, 130);
        return;
      }
      await settleLaunchCleanup(startupFailure, 1);
      return;
    }

    releaseSlotOperationLock();

    if (deps.exitAfterReady) {
      removeLaunchSignalHandlers();
      return;
    }

    const persistForward = (record) => {
      if (deps.owner) return; // v2 publishes inside startOwnedForward
      sessionRecord.forwardPid = record.pid;
      sessionRecord.forwardStartTicks = record.processStartTicks;
      if (deps.owner) {
        writeEnvironmentSession(environmentSessionRoot(registryRoot), {
          ...sessionRecord,
          checkoutPath: worktree,
          parked: false,
          released: false,
        });
      } else {
        writeDevSession(worktree, sessionRecord);
      }
    };
    let sessionActive = true;
    const onUnexpectedTiltExit = async (code) => {
      if (tiltExitHandled) return;
      tiltExitHandled = true;
      sessionActive = false;
      stopPolling();
      if (slotOwnedCleanupInFlight.has(ownerRecord.slotId)) {
        await slotOwnedCleanupInFlight.get(ownerRecord.slotId);
        exitFn(code ?? 0);
        return;
      }
      await settleLaunchCleanup(`tilt exited ${code ?? 0}`, code ?? 0);
    };
    const supervise = deps.supervisePortForward ?? superviseOwnedWebPortForward;
    const incarnationMatches = (s) =>
      !!s &&
      !!launchIncarnation &&
      s.pid === launchIncarnation.pid &&
      s.processStartTicks === launchIncarnation.processStartTicks &&
      s.startedAt === launchIncarnation.startedAt;
    const latestSession = () => {
      if (!deps.owner) return sessionRecord;
      const read = readEnvironmentSessionState(sessionRoot, ownerRecord.slotId);
      return read.state === 'present' &&
        !read.pending &&
        incarnationMatches(read.session)
        ? read.session
        : sessionRecord;
    };
    const spawnForwardChild =
      deps.spawnPortForward ??
      (() => {
        const forward = spawn(
          'kubectl',
          [
            '--context',
            'kind-offscreen-dev',
            '-n',
            ownerRecord.namespace,
            'port-forward',
            'svc/game-web',
            `${gamePort}:3000`,
          ],
          { stdio: 'ignore' },
        );
        return {
          pid: forward.pid ?? null,
          onExit: (cb) => forward.on('exit', (code) => cb(code)),
        };
      });
    /**
     * One awaited v2 transaction: try-only slot lock, reread, incarnation
     * compare, durable intent, spawn, atomic publication of forward fields.
     */
    const startOwnedForward = async () => {
      if (!sessionActive || launchCancelled) return { state: 'cancelled' };
      let lock;
      try {
        lock = acquireSlotLock({
          registryRoot,
          slotId: ownerRecord.slotId,
          lockTimeoutMs: 0,
          tryOnly: true,
        });
      } catch (error) {
        if (isAllocatorRefusal(error) && error.id === 'slot-operation-busy') {
          return { state: 'busy' };
        }
        return { state: 'refused', reason: 'lock-error' };
      }
      try {
        const read = readEnvironmentSessionState(sessionRoot, ownerRecord.slotId);
        if (read.state !== 'present' || read.pending) {
          return { state: 'refused', reason: read.state === 'present' ? 'pending-spawn' : `session-${read.state}` };
        }
        const base = read.session;
        if (
          !incarnationMatches(base) ||
          base.parked === true ||
          base.released === true ||
          base.parkIncomplete === true
        ) {
          return { state: 'cancelled' };
        }
        if (observeProcessIncarnation({ pid: base.pid, processStartTicks: base.processStartTicks }, processDeps).state !== 'owned') {
          return { state: 'cancelled' };
        }
        if (
          base.forwardPid !== null && base.forwardPid !== undefined &&
          observeProcessIncarnation({ pid: base.forwardPid, processStartTicks: base.forwardStartTicks }, processDeps).state !== 'gone'
        ) {
          return { state: 'refused', reason: 'forward-not-gone' };
        }
        {
          const seen = await observeLoopbackPort(probeOccupied, gamePort);
          if (seen !== 'free') {
            return {
              state: 'refused',
              reason: seen === 'occupied' ? 'foreign_port' : 'port_unverified',
            };
          }
        }
        const intent = buildPendingRecord({
          base,
          kind: 'forward',
          owner: ownerRecord,
          worktree,
          startedAt: base.startedAt,
        });
        const attemptId = intent.pendingSpawn.attemptId;
        if (!writeVerified(sessionRoot, intent).ok) {
          return { state: 'refused', reason: 'intent-not-persisted' };
        }
        const forward = spawnForwardChild();
        let exited = false;
        let exitCode = null;
        /** @type {Array<(code: number | null) => void>} */
        const waiters = [];
        forward.onExit?.((code) => {
          exited = true;
          exitCode = code;
          for (const w of waiters) w(code);
        });
        const wrapped = {
          pid: forward.pid ?? null,
          onExit: (cb) => (exited ? cb(exitCode) : waiters.push(cb)),
        };
        if (!wrapped.pid) {
          return clearOwnPending(sessionRoot, ownerRecord.slotId, attemptId, base)
            ? { state: 'no-child' }
            : { state: 'refused', reason: 'rollback-incomplete' };
        }
        const ticks = readStart(wrapped.pid);
        const identity = ticks ? { pid: wrapped.pid, processStartTicks: ticks } : null;
        const settleAndRestore = () =>
          settleOwnedChild({
            identity,
            exited: () => exited,
            signal: signalFn,
            processDeps,
            poll: ownedPoll,
          }) && clearOwnPending(sessionRoot, ownerRecord.slotId, attemptId, base)
            ? { state: 'no-child' }
            : { state: 'refused', reason: 'rollback-incomplete' };
        if (!identity || exited) return settleAndRestore();
        const withChild = recordPendingChild(sessionRoot, intent, identity);
        void withChild;
        const merged = { ...base, forwardPid: identity.pid, forwardStartTicks: identity.processStartTicks };
        let ok = false;
        try {
          ok = writeVerified(sessionRoot, merged, { replacePendingAttemptId: attemptId }).ok === true;
        } catch {
          ok = false;
        }
        if (!ok) {
          const back = readEnvironmentSessionState(sessionRoot, ownerRecord.slotId);
          if (back.state === 'present' && !back.pending && JSON.stringify(back.session) === JSON.stringify(merged)) {
            ok = true;
          } else if (back.state === 'present' && back.pending && back.session.pendingSpawn.attemptId === attemptId) {
            return settleAndRestore();
          } else {
            return { state: 'refused', reason: 'rollback-incomplete' };
          }
        }
        sessionRecord.forwardPid = identity.pid;
        sessionRecord.forwardStartTicks = identity.processStartTicks;
        activeSessionRecord = merged;
        return { state: 'started', child: wrapped };
      } finally {
        lock.release();
      }
    };
    // Bounded reason; cleanup only through the serialized section 3 path.
    // Never signals or scales a replacement.
    const reportSupervisorOutcome = (result) => {
      if (!result || result.ok !== false || launchCleanupSettled) return;
      const reason = `port-forward supervisor stopped: ${String(result.reason ?? 'unknown').slice(0, 80)}`;
      (deps.log ?? ((line) => console.error(line)))(reason);
      void settleLaunchCleanup(reason, 1);
    };
    void supervise({
      ...(deps.owner ? { startOwnedForward } : {}),
      sessionActive: () => sessionActive,
      backendReady:
        deps.webBackendReady ??
        (async () => {
          const web = collectWebDevServerReadiness({
            namespace: ownerRecord.namespace,
            run: runKubectl,
            resolveImageIds:
              deps.resolveDevImageConfigIds ?? resolveDevImageConfigIds,
          });
          return assessWebDevServerReadiness(web).ready;
        }),
      portOccupied: () => probeOccupied(LOOPBACK, gamePort),
      spawnForward: spawnForwardChild,
      readStartTicks: readStart,
      recordForward: persistForward,
    }).then(
      (result) => reportSupervisorOutcome(result),
      (error) =>
        reportSupervisorOutcome({
          ok: false,
          reason: error instanceof Error ? error.message.slice(0, 120) : 'rejected',
        }),
    );

    pollTimer = setInterval(async () => {
      if (announced) return;
      const resolved = await applySelectedSlotHostReadiness(
        observeSlotReadiness({
          namespace: ownerRecord.namespace,
          environmentId: ownerRecord.slotId,
          useRemoteObservations: true,
          observeDeployments: true,
          run: runKubectl,
          spawnFn: deps.spawnFn ?? spawnSync,
          resolveImageIds:
            deps.resolveDevImageConfigIds ?? resolveDevImageConfigIds,
        }),
        { gamePort, fetch: deps.fetch },
      );
      const gameSeen = await observeLoopbackPort(probeOccupied, gamePort);
      const tiltSeen = await observeLoopbackPort(probeOccupied, tiltPort);
      // An unverified port is never announced as ready or free.
      if (gameSeen === 'unknown' || tiltSeen === 'unknown') return;
      const gameOcc = gameSeen === 'occupied';
      const tiltOcc = tiltSeen === 'occupied';
      const latest = latestSession();
      const gameOwned = verifiedOwnedPortHolder(
        latest,
        processDeps,
        'game',
      );
      const tiltOwned = verifiedOwnedPortHolder(
        latest,
        processDeps,
        'tilt',
      );
      const assessment = assessDevLaunch({
        preflightOk: true,
        preflightRefusals: [],
        tiltOnPath: true,
        ports: {
          game: gameOcc ? (gameOwned ? 'owned' : 'foreign') : 'free',
          tilt: tiltOcc ? (tiltOwned ? 'owned' : 'free') : 'free',
        },
        readiness: resolved.readiness,
        gamePort,
        tiltPort,
      });
      const lines = maybeAnnounce(assessment, ownerRecord.slotId);
      if (lines.length > 0) {
        announced = true;
        for (const line of lines) {
          console.log(line);
        }
      }
    }, 5_000);

    child.on('exit', bindStartupTimingCallback((code) => {
      sessionActive = false;
      if (launchCleanupSettled) {
        stopPolling();
        exitFn(code ?? 0);
        return;
      }
      void onUnexpectedTiltExit(code);
    }));
  } finally {
    releaseSlotOperationLock();
  }
}

export async function runDevEnvironmentStop(selection, deps = {}) {
  const stopOperation = beginMonitorOperation('dev.stop');
  const registryRoot = deps.registryRoot ?? devWorktreeRegistryRoot();
  const sessionRoot = environmentSessionRoot(registryRoot);
  const stopRefusal = (error) => {
    if (isSelectionRefusal(error)) {
      (deps.logError ?? console.error)(`${error.id}: ${error.message}`);
      (deps.exit ?? ((code) => process.exit(code)))(1);
      return;
    }
    throw error;
  };
  if (!selection?.record) {
    const legacy = readDevSession(deps.worktree ?? REPO_ROOT);
    const slotId = legacy?.slotId;
    const parkLegacy = () => {
      const stopped = stopDevSession(deps.worktree ?? REPO_ROOT);
      let unexpectedOptional = false;
      if (
        stopped.signalled &&
        stopped.reason === 'pid_and_start_time' &&
        legacy?.namespace
      ) {
        // The legacy path has no optional record: a present optional
        // Deployment is unexpected and is neither scaled nor released.
        unexpectedOptional = desiredLeftoverRoles(
          (deps.readDesiredReplicas ?? readDevSlotDesiredReplicas)(
            legacy.namespace,
          ),
          null,
        ).includes('agent-worker');
        if (unexpectedOptional) {
          (deps.logError ?? console.error)(
            `Refusing to release ${legacy.namespace}: unexpected_optional_resource`,
          );
        } else {
          (deps.scaleWorkloads ?? scaleDevSlotWorkloads)(legacy.namespace);
        }
      }
      const quiet =
        !unexpectedOptional &&
        (stopped.signalled ||
          stopped.reason === 'no_session' ||
          stopped.reason === 'not_running');
      if (quiet) stopOperation?.finish('success');
      else stopOperation?.fail('failure');
      (deps.exit ?? ((code) => process.exit(code)))(quiet ? 0 : 1);
    };
    if (slotId) {
      try {
        await ensureSerializedSlotOwnedCleanup(slotId, async () =>
          withSlotEnvironmentOperationLock(registryRoot, slotId, parkLegacy),
        );
      } catch (error) {
        stopOperation?.fail('failure');
        stopRefusal(error);
      }
      return;
    }
    parkLegacy();
    return;
  }
  try {
    const result = await ensureSerializedSlotOwnedCleanup(
      selection.record.slotId,
      async () =>
        withSlotEnvironmentOperationLock(
          registryRoot,
          selection.record.slotId,
          (slotLock) => {
            // Reread the actual owner under the lock; selection is only the
            // expected scope, never authority.
            const actual = readExistingRegistryV2(registryRoot)
              .environmentsById?.[selection.record.slotId];
            const exp = selection.record;
            if (
              !actual ||
              actual.worktreePath !== exp.worktreePath ||
              actual.namespace !== exp.namespace ||
              actual.ports?.game !== exp.ports?.game ||
              actual.ports?.tilt !== exp.ports?.tilt
            ) {
              return {
                ok: false,
                released: false,
                reason: 'selection-scope-mismatch',
              };
            }
            return parkSelectedEnvironment({
              ...buildAgentParkInputs({
                registryRoot,
                owner: actual,
                slotLock,
                deps,
              }),
              ...buildApiParkInputs({
                registryRoot,
                owner: actual,
                slotLock,
                deps,
              }),
              owner: actual,
              sessionRoot,
              signal: deps.signal ?? ((pid, sig) => process.kill(pid, sig)),
              processDeps: {
                pidAlive: deps.pidAlive ?? pidAlive,
                readStartTicks:
                  deps.readStartTicks ?? ((pid) => readProcessStartTicks(pid)),
                sleep: deps.ownedProcessPoll ?? waitOwnedProcessExitPoll,
              },
              scaleRole:
                deps.scaleRole ??
                ((namespace, role) =>
                  scaleDevSlotWorkloads(namespace, spawnSync, [role])),
              readDesiredReplicas:
                deps.readDesiredReplicas ??
                ((namespace) => readDevSlotDesiredReplicas(namespace)),
              portOccupied:
                deps.portOccupied ??
                ((ports) => observeOwnedLoopbackPortsSync(ports)),
            });
          },
        ),
    );
    if (!result.ok || !result.released) {
      stopOperation?.fail('failure');
      (deps.logError ?? console.error)(
        `Refusing to release ${selection.record.slotId}: ${result.reason}`,
      );
      (deps.exit ?? ((code) => process.exit(code)))(1);
    }
    stopOperation?.finish('success');
    (deps.exit ?? ((code) => process.exit(code)))(0);
  } catch (error) {
    stopOperation?.fail('failure');
    stopRefusal(error);
  }
}
