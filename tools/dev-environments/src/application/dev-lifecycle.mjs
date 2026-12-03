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
import { ORDINARY_DEPLOYMENT_IDENTITIES } from '../domain/dev-slot-topology.mjs';
import {
  D08_LAUNCH_ENV,
  d08HandoffPath,
  readD08Handoff,
  scrubD08Env,
  validateD08SessionFixture,
  writeD08Handoff,
} from '../domain/d08-fixture.mjs';
import {
  classifyD08Inventory,
  inspectD08Layout,
  ensureD08DisabledZero,
  ensureOrdinarySlotParkQuiescence,
  ORDINARY_PARK_BARRIER_BUDGET_MS,
  observeD08NamespaceIdentity,
  planOwnedDeploymentScale,
  readD08Inventory,
} from '../application/d08-zero-barrier.mjs';
import { observeD08Ready } from '../application/d08-ready.mjs';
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
const SLOT_WORKLOADS = ORDINARY_DEPLOYMENT_IDENTITIES;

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
  for (const role of selected) {
    const observed = spawnFn(
      'kubectl',
      [
        '--context',
        'kind-offscreen-dev',
        '-n',
        namespace,
        'get',
        'deploy',
        role,
        '--ignore-not-found',
        '-o',
        'jsonpath={.metadata.name}',
      ],
      { encoding: 'utf8' },
    );
    if (observed.status !== 0) {
      throw new Error(
        observed.stderr || `scale inventory failed for ${namespace}/${role}`,
      );
    }
    if (String(observed.stdout).trim() === '') continue;
    const result = spawnFn(
      'kubectl',
      [
        '--context',
        'kind-offscreen-dev',
        '-n',
        namespace,
        'scale',
        'deploy',
        role,
        '--replicas=0',
      ],
      { encoding: 'utf8' },
    );
    if (result.status !== 0) {
      throw new Error(result.stderr || `scale failed for ${namespace}/${role}`);
    }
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
  const sessionRead = readEnvironmentSessionState(
    sessionRoot,
    input.owner.slotId,
  );
  if (sessionRead.state === 'unreadable' || sessionRead.state === 'corrupt') {
    // Corrupt/unreadable is never absence: no signal, scale or write.
    log(
      `rollback-incomplete: ${input.reason}; session-${sessionRead.state}; ${JSON.stringify(ownedResources)}`,
    );
    return {
      ok: false,
      id: 'rollback-incomplete',
      parked: false,
      reason: `session-${sessionRead.state}`,
      ownedResources,
    };
  }
  const environmentSession =
    sessionRead.state === 'present' ? sessionRead.session : null;
  const signal =
    input.signal ?? ((childPid, sig) => process.kill(childPid, sig));
  const workloadsTouched = input.workloadsTouched !== false;
  // v2 only: one authoritative namespace identity for this whole attempt.
  const identity =
    input.v2 === true
      ? makeD08NamespaceIdentity({
          deps: input,
          boundNamespaceUid: input.boundNamespaceUid ?? null,
        })
      : null;
  const fencedScale = identity
    ? makeD08FencedScale({ deps: input, owner: input.owner, identity })
    : null;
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
    if (input.v2 === true) {
      // Positive absent session: read-only layout check before any signal or
      // scale, even when no workload was touched.
      const pre = makeD08ParkPreflight({
        deps: input,
        boundNamespaceUid: input.boundNamespaceUid ?? null,
        identity,
      })({
        owner: input.owner,
        session: null,
      });
      if (pre.ok !== true) {
        log(
          `rollback-incomplete: ${input.reason}; d08_preflight:${pre.reason}; ${JSON.stringify(ownedResources)}`,
        );
        return {
          ok: false,
          id: 'rollback-incomplete',
          parked: false,
          reason: `d08_preflight:${pre.reason}`,
          ownedResources,
        };
      }
    }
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
      if (identity) {
        // No-session route has no park custody guard: fresh physical identity
        // is verified here, immediately before the first affected mutation.
        const physical = identity.check(input.owner);
        if (!physical.ok) throw new Error(`custody_namespace:${physical.reason}`);
      }
      const scaleAll = input.scaleRole
        ? SLOT_WORKLOADS.forEach((role) => input.scaleRole(namespace, role))
        : fencedScale
          ? SLOT_WORKLOADS.forEach((role) => fencedScale(namespace, role))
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
    if (input.v2 === true) {
      // S2 positive zero before any parked claim; same identity re-read.
      const zero = makeD08ParkBarrier({
        registryRoot: input.registryRoot,
        slotLock: input.slotLock,
        processDeps: {
          pidAlive: input.pidAlive ?? pidAlive,
          readStartTicks:
            input.readStartTicks ?? ((pid) => readProcessStartTicks(pid)),
        },
        deps: input,
        boundNamespaceUid: input.boundNamespaceUid ?? null,
        identity,
      })({ owner: input.owner, session: null });
      if (
        zero?.ok !== true ||
        (zero.state !== 'disabled' && zero.state !== 'absent')
      ) {
        log(
          `rollback-incomplete: ${input.reason}; d08_barrier:${zero?.reason ?? 'not-zero'}; ${JSON.stringify(ownedResources)}`,
        );
        return {
          ok: false,
          id: 'rollback-incomplete',
          parked: false,
          reason: `d08_barrier:${zero?.reason ?? 'not-zero'}`,
          ownedResources,
        };
      }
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
        fencedScale ??
        ((ns, role) => scaleDevSlotWorkloads(ns, spawnSync, [role])),
      readDesiredReplicas:
        input.readDesiredReplicas ?? ((ns) => readDevSlotDesiredReplicas(ns)),
      portOccupied:
        input.portOccupied ?? ((ports) => observeOwnedLoopbackPortsSync(ports)),
      ...agentInputs,
      ...apiInputs,
      slotLock: input.slotLock,
      d08Preflight: makeD08ParkPreflight({
        deps: input,
        boundNamespaceUid: input.boundNamespaceUid ?? null,
        identity,
      }),
      d08Custody: makeD08Custody({
        registryRoot: input.registryRoot,
        slotLock: input.slotLock,
        processDeps: {
          pidAlive: input.pidAlive ?? pidAlive,
          readStartTicks:
            input.readStartTicks ?? ((pid) => readProcessStartTicks(pid)),
        },
        identity,
      }),
      d08Barrier: makeD08ParkBarrier({
        registryRoot: input.registryRoot,
        slotLock: input.slotLock,
        processDeps: {
          pidAlive: input.pidAlive ?? pidAlive,
          readStartTicks:
            input.readStartTicks ?? ((pid) => readProcessStartTicks(pid)),
        },
        deps: input,
        boundNamespaceUid: input.boundNamespaceUid ?? null,
        identity,
      }),
      d08Cleanup: makeD08HandoffCleanup({
        registryRoot: input.registryRoot,
        deps: input,
      }),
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

function readRoleDesiredReplicas(namespace, role, spawnFn) {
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
      '--ignore-not-found',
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
  const text = String(result.stdout).trim();
  if (text === '') return null;
  const replicas = Number(text);
  if (!Number.isSafeInteger(replicas) || replicas < 0) {
    throw new Error(`replica read ambiguous for ${namespace}/${role}`);
  }
  return replicas;
}

export function readDevSlotDesiredReplicas(namespace, spawnFn = spawnSync) {
  if (!SLOT_NAMESPACE.test(namespace)) {
    throw new Error(`refusing to read workloads in ${namespace}`);
  }
  const desired = {};
  for (const role of SLOT_WORKLOADS) {
    const replicas = readRoleDesiredReplicas(namespace, role, spawnFn);
    if (replicas !== null) desired[role] = replicas;
  }
  const agentReplicas = readRoleDesiredReplicas(
    namespace,
    'agent-worker',
    spawnFn,
  );
  if (agentReplicas !== null) desired['agent-worker'] = agentReplicas;
  const apiReplicas = readRoleDesiredReplicas(
    namespace,
    'api-foundation',
    spawnFn,
  );
  if (apiReplicas !== null) desired['api-foundation'] = apiReplicas;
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
 * @param {{ game: string, tilt: string }} urls
 * @returns {string[]}
 */
export function formatReadyLines(urls) {
  return [`Game: ${urls.game}`, `Tilt UI: ${urls.tilt}`];
}

/**
 * URL announcement waits on maybeAnnounce: the live CLI polls deployment readiness
 * and only prints lines when assessDevLaunch returns non-null urls.
 *
 * @param {{ urls?: { game: string, tilt: string } | null } | unknown} assessment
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
    const parkOwner = { ...input.owner, worktreePath: input.worktree };
    const identity = makeD08NamespaceIdentity({
      deps,
      boundNamespaceUid: input.boundNamespaceUid ?? null,
    });
    const park = parkSelectedEnvironment({
      owner: parkOwner,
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
        makeD08FencedScale({ deps, owner: parkOwner, identity }),
      readDesiredReplicas:
        deps.readDesiredReplicas ?? ((ns) => readDevSlotDesiredReplicas(ns)),
      // Production default: both owned loopback ports must be positively free.
      portOccupied:
        deps.portOccupied ?? ((ports) => observeOwnedLoopbackPortsSync(ports)),
      ...agentInputs,
      ...apiInputs,
      slotLock,
      d08Preflight: makeD08ParkPreflight({
        deps,
        boundNamespaceUid: input.boundNamespaceUid ?? null,
        identity,
      }),
      d08Custody: makeD08Custody({
        registryRoot: input.registryRoot,
        slotLock,
        processDeps: {
          pidAlive: deps.pidAlive ?? pidAlive,
          readStartTicks: readStart,
        },
        identity,
      }),
      d08Barrier: makeD08ParkBarrier({
        registryRoot: input.registryRoot,
        slotLock,
        processDeps: {
          pidAlive: deps.pidAlive ?? pidAlive,
          readStartTicks: readStart,
        },
        deps,
        boundNamespaceUid: input.boundNamespaceUid ?? null,
        identity,
      }),
      d08Cleanup: makeD08HandoffCleanup({
        registryRoot: input.registryRoot,
        deps,
      }),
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
    boundNamespaceUid: input.boundNamespaceUid ?? null,
    d08Run: deps.d08Run,
    execKubectl: deps.execKubectl,
    d08Clock: deps.d08Clock,
    d08Wait: deps.d08Wait,
  });
}

/**
 * @param {Parameters<typeof runOwnedEnvironmentParkOperation>[0]} input
 * @param {{ launcherHoldsOperationLock?: boolean }} [options]
 */
async function settleOwnedEnvironmentPark(input, options = {}) {
  // A written D08 attempt keeps custody even when workloads were never touched.
  let d08Held = input.sessionRecord?.d08Fixture !== undefined;
  if (!d08Held && input.deps?.owner && input.registryRoot) {
    try {
      d08Held =
        readEnvironmentSession(
          environmentSessionRoot(input.registryRoot),
          input.owner.slotId,
        )?.d08Fixture !== undefined;
    } catch {
      d08Held = true;
    }
  }
  if (!input.workloadsTouched && !d08Held) {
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

/**
 * @internal Launch orchestration tests only; bypasses the public startup gate.
 */
export async function runScopedDevTiltLaunchForTests(deps = {}) {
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
function recordPendingChild(
  sessionRoot,
  pendingRecord,
  child,
  write = writeEnvironmentSessionVerified,
) {
  const next = {
    ...pendingRecord,
    pendingSpawn: { ...pendingRecord.pendingSpawn, child },
  };
  const written = write(sessionRoot, next, {
    replacePendingAttemptId: pendingRecord.pendingSpawn.attemptId,
  });
  return written.ok ? next : pendingRecord;
}

/**
 * Remove only this attempt's pending fence: restore the base, or unlink the
 * exact absent-base stub. Returns false (pending retained) on any doubt.
 */
function clearOwnPending(
  sessionRoot,
  slotId,
  attemptId,
  restore,
  write = writeEnvironmentSessionVerified,
) {
  if (restore) {
    return (
      write(sessionRoot, restore, {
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

const D08_KUBE_BASE = ['--context', DEV_CLUSTER, '--request-timeout=5s'];

/** spawnSync-shaped bounded runner for the D08 inventory/barrier adapters. */
function d08Runner(deps, runKubectl) {
  return (args, opts) =>
    deps.d08Run
      ? deps.d08Run(args, opts)
      : deps.execKubectl
        ? runKubectl(args, opts)
        : spawnSync('kubectl', args, { encoding: 'utf8', ...(opts ?? {}) });
}

/** CAS JSON-patch adapter for the S2 barrier; every doubt is unknown. */
function d08PatchAdapter(run) {
  return (owner, { name, patch, timeoutMs }) => {
    try {
      const r = run(
        [
          ...D08_KUBE_BASE,
          '-n',
          owner.namespace,
          'patch',
          'deployment',
          name,
          '--type=json',
          '-p',
          JSON.stringify(patch),
          '-o',
          'json',
        ],
        { encoding: 'utf8', timeout: timeoutMs, timeoutMs, maxBuffer: 8 * 1024 * 1024 },
      );
      if (!r || r.error || r.signal || r.status !== 0 || typeof r.stdout !== 'string')
        return { kind: 'unknown', reason: 'patch-failed' };
      return { kind: 'patched', deployment: JSON.parse(r.stdout) };
    } catch {
      return { kind: 'unknown', reason: 'patch-fault' };
    }
  };
}

/**
 * Selected-D08 admission (S4b): attached v2, no optional role selected or
 * active, no pending, positively stopped exact processes. Static refusal id
 * or null. No allocation or mutation.
 */
function d08AdmissionRefusal({ deps, ownerRecord, session, processDeps }) {
  const sel = deps.d08FixtureSelection;
  if (!deps.owner || !ownerRecord.worktreePath || sel.slotId !== ownerRecord.slotId)
    return 'd08-fixture-scope';
  if (
    deps.agentWorkerSelection !== undefined ||
    deps.apiFoundationSelection !== undefined
  )
    return 'd08-optional-role-selected';
  // Retained optional records must be positively parked (S3a); never erased.
  for (const record of [ownerRecord.agentWorker, ownerRecord.apiFoundation]) {
    if (record !== undefined && record !== null && record.phase !== 'parked')
      return 'd08-optional-role-active';
  }
  if (session?.agentWorker !== undefined || session?.apiFoundation !== undefined)
    return 'd08-optional-role-active';
  if (session === null || session === undefined) return null;
  if (hasPendingSpawn(session)) return 'pending-spawn';
  const observed = observeV2SessionOwnership({
    owner: ownerRecord,
    session,
    processDeps,
  });
  if (observed.state !== 'parked' || observed.processesStopped !== true)
    return `d08-not-stopped:${observed.reason}`;
  try {
    const held = validateD08SessionFixture(session, ownerRecord);
    if (held && held.phase !== 'disabled') return 'd08-unresolved-fixture';
  } catch {
    return 'd08-session-corrupt';
  }
  return null;
}

/**
 * Real S2 owner re-verification under the held slot lock. Returns exactly
 * `true` only when the fresh attached v2 registry owner still matches the
 * expected slot, checkout, ports, namespace UID and lease/process identity,
 * and the session (when present) is neither conflicting nor unknown.
 */
export function d08OwnerObserver({
  registryRoot,
  slotLock,
  ownerRecord,
  session,
  processDeps,
}) {
  return () => {
    try {
      if (slotLock?.isHeld?.() !== true || !registryRoot) return false;
      if (typeof ownerRecord?.worktreePath !== 'string') return false;
      const fresh = readExistingRegistryV2(registryRoot).environmentsById?.[
        ownerRecord.slotId
      ];
      if (
        !fresh ||
        fresh.slotId !== ownerRecord.slotId ||
        fresh.worktreePath !== ownerRecord.worktreePath ||
        fresh.namespace !== ownerRecord.namespace ||
        fresh.ports?.game !== ownerRecord.ports?.game ||
        fresh.ports?.tilt !== ownerRecord.ports?.tilt
      )
        return false;
      const uid = fresh.resourceUids?.namespace ?? null;
      if ((ownerRecord.resourceUids?.namespace ?? null) !== uid) return false;
      const same = (a, b) =>
        JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
      if (
        !same(fresh.lease, ownerRecord.lease) ||
        !same(fresh.processIdentity, ownerRecord.processIdentity)
      )
        return false;
      if (session) {
        if (
          session.slotId !== fresh.slotId ||
          session.checkoutPath !== fresh.worktreePath ||
          session.gamePort !== fresh.ports.game ||
          session.tiltPort !== fresh.ports.tilt
        )
          return false;
        const fx = session.d08Fixture;
        if (fx && uid !== null && fx.namespaceUid !== uid) return false;
        // Transitional ordinary launch flags (park-flags-inconsistent) are
        // not a D08 ownership claim; every other conflict/unknown refuses.
        const seen = observeV2SessionOwnership({
          owner: fresh,
          session,
          processDeps,
        });
        if (
          seen.state === 'unknown' ||
          (seen.state === 'conflict' &&
            (fx || seen.reason !== 'park-flags-inconsistent'))
        )
          return false;
      }
      return true;
    } catch {
      return false;
    }
  };
}

/**
 * Per-attempt authoritative namespace identity (D08-SA-H01). One instance is
 * shared by the preflight, custody guard, fenced scale and barrier of a single
 * park/rollback attempt under the held slot lock. The UID is the launch-bound
 * value, valid fixture metadata, the registry UID, or the first positively
 * observed owned namespace; once bound it is never replaced: any different
 * physical UID, or a conflict between recorded sources, refuses.
 *
 * @param {{ boundNamespaceUid?: string | null, deps: any }} input
 */
function makeD08NamespaceIdentity({ deps, boundNamespaceUid = null }) {
  let bound = boundNamespaceUid ?? null;
  /** @param {...(string | null | undefined)} recorded */
  const reconcileRecorded = (...recorded) => {
    for (const uid of recorded) {
      if (uid === null || uid === undefined) continue;
      if (bound === null) bound = uid;
      else if (bound !== uid) return false;
    }
    return true;
  };
  return {
    get bound() {
      return bound;
    },
    /** Bind (or confirm) a UID positively observed in an owned namespace. */
    adopt(uid) {
      if (typeof uid !== 'string') return false;
      return reconcileRecorded(uid);
    },
    /** Recorded identity (fixture, registry) must agree with the bound one. */
    recorded(...uids) {
      return reconcileRecorded(...uids);
    },
    /**
     * Fresh physical read of the owned namespace identity. Refuses unknown,
     * absent-with-identity, foreign, deleting or replaced; binds on the first
     * positive observation only when nothing is bound yet.
     */
    check(owner, fixtureUid = null) {
      if (!reconcileRecorded(fixtureUid, owner?.resourceUids?.namespace ?? null))
        return { ok: false, reason: 'namespace-uid-conflict' };
      const run = d08Runner(deps, (args, opts) =>
        spawnSync('kubectl', args, { encoding: 'utf8', ...(opts ?? {}) }),
      );
      const seen = observeD08NamespaceIdentity(owner, { run });
      if (!seen.ok) return { ok: false, reason: seen.reason };
      if (seen.state === 'absent')
        return bound === null
          ? { ok: true, state: 'absent' }
          : { ok: false, reason: 'namespace-missing' };
      if (bound !== null && seen.uid !== bound)
        return { ok: false, reason: 'namespace-uid-changed' };
      bound = seen.uid;
      return { ok: true, state: 'present', uid: seen.uid };
    },
  };
}

/**
 * Production v2 scale of one application role, fenced on actual physical
 * identity: fresh inventory, bound namespace UID, exactly one owned Deployment,
 * and a JSON patch whose `test` operations on the Deployment UID and
 * resourceVersion make the server reject a replaced or changed object. A
 * name-based unconditional scale is never issued. Throws on any doubt.
 *
 * @param {{ deps: any, owner: Record<string, any>, identity: ReturnType<typeof makeD08NamespaceIdentity> }} input
 */
function makeD08FencedScale({ deps, owner, identity }) {
  return (namespace, role) => {
    if (namespace !== owner.namespace || !SLOT_NAMESPACE.test(namespace))
      throw new Error(`refusing to scale workloads in ${namespace}`);
    const run = d08Runner(deps, (args, opts) =>
      spawnSync('kubectl', args, { encoding: 'utf8', ...(opts ?? {}) }),
    );
    const inventory = readD08Inventory(owner, { run });
    const first = planOwnedDeploymentScale(
      owner,
      inventory,
      role,
      identity.bound ?? owner.resourceUids?.namespace ?? null,
    );
    if (!first.ok) throw new Error(`scale-refused:${role}:${first.reason}`);
    // Bind the first positively observed identity; a conflict refuses.
    if (first.namespaceUid !== null && !identity.adopt(first.namespaceUid))
      throw new Error(`scale-refused:${role}:namespace-uid-changed`);
    // The namespace read inside the inventory precedes the Deployment list, so
    // a replaced namespace could present fresh Deployments under a stale
    // namespace UID. Require a fresh positive observation of the same bound
    // UID after planning, before a no-op or any patch. No retry or adoption.
    const physical = identity.check(owner);
    if (
      !physical.ok ||
      physical.state !== 'present' ||
      physical.uid !== identity.bound ||
      (first.namespaceUid !== null && physical.uid !== first.namespaceUid)
    )
      throw new Error(
        `scale-refused:${role}:${physical.ok ? 'namespace-not-confirmed' : physical.reason}`,
      );
    if (first.absent === true) return namespace;
    if (first.noop) return namespace;
    const patched = d08PatchAdapter(run)(owner, {
      name: first.name,
      patch: first.patch,
      timeoutMs: 5000,
    });
    if (patched.kind !== 'patched')
      throw new Error(`scale-refused:${role}:${patched.reason}`);
    const after = patched.deployment;
    if (
      after?.metadata?.uid !== first.uid ||
      after?.spec?.replicas !== 0
    )
      throw new Error(`scale-refused:${role}:scale-not-confirmed`);
    return namespace;
  };
}

/**
 * Private custody guard for `parkSelectedEnvironment` (exact-prior transition):
 * fresh registry owner and captured session bytes must still describe the
 * same owner. After the authorized reservation release only the immutable
 * identity (slot, checkout, ports, namespace and UID) is compared and the
 * lease must be gone.
 */
function makeD08Custody({ registryRoot, slotLock, processDeps, identity = null }) {
  return ({ expectedPrior, expectedOwner, released }) => {
    try {
      if (!expectedOwner) return { ok: false, reason: 'custody_owner_missing' };
      let prior = null;
      if (expectedPrior?.state === 'present') {
        try {
          prior = JSON.parse(expectedPrior.rawText);
        } catch {
          return { ok: false, reason: 'custody_prior_corrupt' };
        }
      }
      if (released) {
        const fresh = readExistingRegistryV2(registryRoot).environmentsById?.[
          expectedOwner.slotId
        ];
        const ok =
          slotLock?.isHeld?.() === true &&
          fresh &&
          fresh.worktreePath === expectedOwner.worktreePath &&
          fresh.namespace === expectedOwner.namespace &&
          fresh.ports?.game === expectedOwner.ports?.game &&
          fresh.ports?.tilt === expectedOwner.ports?.tilt &&
          (fresh.resourceUids?.namespace ?? null) ===
            (expectedOwner.resourceUids?.namespace ?? null) &&
          !fresh.lease;
        return ok ? { ok: true } : { ok: false, reason: 'custody_owner_changed' };
      }
      const ok = d08OwnerObserver({
        registryRoot,
        slotLock,
        ownerRecord: expectedOwner,
        // Mid-launch session flags are transitional; only a D08 record is
        // additionally bound (namespace UID) by the owner observer.
        session: prior?.d08Fixture ? prior : null,
        processDeps,
      })();
      if (!ok) return { ok: false, reason: 'custody_owner_changed' };
      // Fresh physical namespace identity before any affected effect or write.
      if (identity) {
        const physical = identity.check(
          expectedOwner,
          prior?.d08Fixture?.namespaceUid ?? null,
        );
        if (!physical.ok)
          return { ok: false, reason: `custody_namespace:${physical.reason}` };
      }
      return { ok: true };
    } catch {
      return { ok: false, reason: 'custody_owner_changed' };
    }
  };
}

/** S2 barrier under the held slot lock; returns {ok,...} (proves zero/disabled or absent). */
function d08Barrier({
  deps,
  ownerRecord,
  run,
  expected,
  processDeps,
  session,
  registryRoot,
  slotLock,
}) {
  const stopped = () => {
    if (!session) return true;
    // Fresh observation of each recorded exact identity (never a flag): only
    // gone, absent or a reused PID proves the original writer stopped.
    const stoppedState = (record) => {
      const seen = observeProcessIncarnation(record, processDeps);
      return (
        seen.state === 'gone' ||
        seen.state === 'absent' ||
        seen.state === 'reused'
      );
    };
    return (
      stoppedState({
        pid: session.pid,
        processStartTicks: session.processStartTicks,
      }) &&
      stoppedState({
        pid: session.forwardPid,
        processStartTicks: session.forwardStartTicks,
      })
    );
  };
  return ensureD08DisabledZero({
    owner: ownerRecord,
    expected,
    clock: deps.d08Clock ?? (() => performance.now()),
    deadlineMs: (deps.d08Clock ?? (() => performance.now()))() + 60000,
    observeWriterStopped: stopped,
    observeOwner: d08OwnerObserver({
      registryRoot,
      slotLock,
      ownerRecord,
      session,
      processDeps,
    }),
    read: (o, opts) =>
      readD08Inventory(o, { run, timeoutMs: opts?.timeoutMs }),
    patch: d08PatchAdapter(run),
    wait: deps.d08Wait ?? ((ms) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms)),
  });
}

/**
 * Shared synchronous park barrier (S4c) for all three park callers. Every
 * doubt is a refusal. Ordinary v2 without D08 metadata proceeds only on a
 * positive disabled/absent inventory (enabled without metadata: no mutation).
 */
function makeD08ParkBarrier({
  registryRoot,
  slotLock,
  processDeps,
  deps,
  boundNamespaceUid: staticBound = null,
  identity = null,
}) {
  return ({ owner, session }) => {
    try {
      const boundNamespaceUid = identity?.bound ?? staticBound;
      const run = d08Runner(deps, (args, opts) =>
        spawnSync('kubectl', args, { encoding: 'utf8', ...(opts ?? {}) }),
      );
      if (session && hasPendingSpawn(session))
        return { ok: false, reason: 'pending-spawn' };
      const held = session?.d08Fixture;
      if (held) validateD08SessionFixture(session, owner);
      if (!held) {
        // Ordinary no-metadata park: D08 residue must not be enabled; the full
        // slot namespace must reach observed zero with no Pods before release.
        const expectedUid =
          identity?.bound ??
          boundNamespaceUid ??
          owner.resourceUids?.namespace ??
          null;
        const lay = inspectD08Layout(
          owner,
          readD08Inventory(owner, { run }),
          expectedUid,
        );
        if (!lay.ok) return { ok: false, reason: lay.reason };
        if (
          lay.state === 'enabled' ||
          lay.state === 'selected' ||
          lay.state === 'partial'
        ) {
          return { ok: false, reason: `d08-${lay.state}-without-metadata` };
        }
        const stopped = () => {
          if (!session) return true;
          const stoppedState = (record) => {
            const seen = observeProcessIncarnation(record, processDeps);
            return (
              seen.state === 'gone' ||
              seen.state === 'absent' ||
              seen.state === 'reused'
            );
          };
          return (
            stoppedState({
              pid: session.pid,
              processStartTicks: session.processStartTicks,
            }) &&
            stoppedState({
              pid: session.forwardPid,
              processStartTicks: session.forwardStartTicks,
            })
          );
        };
        return ensureOrdinarySlotParkQuiescence({
          owner,
          expectedNamespaceUid: expectedUid,
          clock: deps.d08Clock ?? (() => performance.now()),
          deadlineMs:
            (deps.d08Clock ?? (() => performance.now()))() +
            ORDINARY_PARK_BARRIER_BUDGET_MS,
          observeWriterStopped: stopped,
          observeOwner: d08OwnerObserver({
            registryRoot,
            slotLock,
            ownerRecord: owner,
            session,
            processDeps,
          }),
          read: (o, opts) =>
            readD08Inventory(o, { run, timeoutMs: opts?.timeoutMs }),
          wait:
            deps.d08Wait ??
            ((ms) =>
              Atomics.wait(
                new Int32Array(new SharedArrayBuffer(4)),
                0,
                0,
                ms,
              )),
        });
      }
      return d08Barrier({
        deps,
        ownerRecord: owner,
        run,
        processDeps,
        session,
        expected:
          held && held.phase !== 'disabled'
            ? { namespaceUid: held.namespaceUid, roles: held.roles }
            : boundNamespaceUid && !held
              ? { namespaceUid: boundNamespaceUid, roles: {} }
              : null,
        registryRoot,
        slotLock,
      });
    } catch {
      return { ok: false, reason: 'd08-park-barrier-fault' };
    }
  };
}

/**
 * Read-only layout preflight for `parkSelectedEnvironment`, before any signal
 * or scale. Ordinary no-metadata: only absent/disabled. Held same-scope D08
 * metadata: any positively classified layout bound to the recorded UID.
 * Unknown, foreign or partial-without-metadata is a refusal.
 */
function makeD08ParkPreflight({
  deps,
  boundNamespaceUid: staticBound = null,
  identity = null,
}) {
  return ({ owner, session }) => {
    try {
      const boundNamespaceUid = identity?.bound ?? staticBound;
      const run = d08Runner(deps, (args, opts) =>
        spawnSync('kubectl', args, { encoding: 'utf8', ...(opts ?? {}) }),
      );
      const held = session?.d08Fixture;
      const lay = inspectD08Layout(
        owner,
        readD08Inventory(owner, { run }),
        boundNamespaceUid ??
          held?.namespaceUid ??
          owner.resourceUids?.namespace ??
          null,
      );
      if (!lay.ok) return { ok: false, reason: lay.reason };
      if (held && boundNamespaceUid && held.namespaceUid !== boundNamespaceUid)
        return { ok: false, reason: 'namespace-uid-changed' };
      // First positive physical observation binds the attempt identity.
      if (identity && lay.namespaceUid && !identity.adopt(lay.namespaceUid))
        return { ok: false, reason: 'namespace-uid-changed' };
      if (!held && lay.state !== 'absent' && lay.state !== 'disabled')
        return { ok: false, reason: `${lay.state}-without-metadata` };
      return { ok: true };
    } catch {
      return { ok: false, reason: 'preflight-fault' };
    }
  };
}

/** Remove the exact derived handoff after release and fresh disabled/absent inventory. */
function makeD08HandoffCleanup({ registryRoot, deps }) {
  return ({ owner, session }) => {
    const fx = session?.d08Fixture;
    if (!fx) return true;
    try {
      const run = d08Runner(deps, (args, opts) =>
        spawnSync('kubectl', args, { encoding: 'utf8', ...(opts ?? {}) }),
      );
      const cls = classifyD08Inventory(owner, readD08Inventory(owner, { run }));
      if (!cls.ok || (cls.state !== 'disabled' && cls.state !== 'absent'))
        return false;
      unlinkSync(
        d08HandoffPath(environmentSessionRoot(registryRoot), owner.slotId, fx.launchId),
      );
      return true;
    } catch {
      // Inert orphan; never re-enable.
      return false;
    }
  };
}

/** Park-incomplete D08 record for a settled pre-publication abort (S4c). */
function d08ParkIncompleteRecord(pending, identity) {
  const { pendingSpawn, ...rest } = pending;
  return {
    ...rest,
    pid: identity?.pid ?? null,
    processStartTicks: identity?.processStartTicks ?? null,
    forwardPid: null,
    forwardStartTicks: null,
    startedAt: pendingSpawn.startedAt,
    d08Fixture: { ...pending.d08Fixture, phase: 'park-incomplete' },
    stopped: true,
    processesStopped: true,
    parked: false,
    released: false,
    parkIncomplete: true,
  };
}

/** @param {RunDevTiltLaunchDeps} deps */
async function runScopedDevTiltLaunch(deps) {
  const writeVerifiedRaw = deps.writeSessionVerified ?? writeEnvironmentSessionVerified;
  // v2 exact-prior custody: every launch session write is a CAS against the
  // bytes captured under the held slot lock, advanced only from the verified
  // readback of this launch's own writes. v1 routes pass straight through.
  /** @type {{ state: 'missing' } | { state: 'present', rawText: string } | null} */
  let launchPrior = null;
  const capturePrior = (sessionRootPath, slotId) => {
    const read = readEnvironmentSessionState(sessionRootPath, slotId);
    launchPrior =
      read.state === 'present'
        ? { state: 'present', rawText: read.rawText }
        : read.state === 'missing'
          ? { state: 'missing' }
          : null;
  };
  const writeVerified = (root, record, opts = {}) => {
    if (!deps.owner) return writeVerifiedRaw(root, record, opts);
    const lock = slotOperationLock;
    if (!lock || launchPrior === null)
      return { ok: false, reason: 'launch-custody-unavailable' };
    const result = writeVerifiedRaw(root, record, {
      ...opts,
      expectedPrior: launchPrior,
      slotLock: lock,
    }); 
    if (result?.ok === true) capturePrior(root, String(record.slotId));
    return result;
  };
  const persistRoleSession = (root, record) => {
    const w = writeVerified(root, record);
    if (!w.ok) throw new Error(w.reason ?? 'session-write-failed');
  };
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

  if (deps.agentWorkerSelection !== undefined) {
    refuseAndExit(
      [
        {
          id: 'agent-worker-retired',
          message:
            'the synthetic agent-worker experiment is retired; optional activation is unavailable until a new worker deployment contract is designed',
        },
      ],
      exitFn,
      { slotId: ownerRecord.slotId, phase: 'admission' },
    );
    return;
  }
  if (deps.apiFoundationSelection !== undefined) {
    refuseAndExit(
      [
        {
          id: 'api-foundation-retired',
          message:
            'the private API foundation experiment is retired; optional activation is unavailable until a new API role contract is designed',
        },
      ],
      exitFn,
      { slotId: ownerRecord.slotId, phase: 'admission' },
    );
    return;
  }
  if (deps.d08FixtureSelection !== undefined) {
    refuseAndExit(
      [
        {
          id: 'd08-fixture-retired',
          message:
            'the D08 qualification fixture activation route is retired; stored sessions and recovery metadata remain inspectable',
        },
      ],
      exitFn,
      { slotId: ownerRecord.slotId, phase: 'admission' },
    );
    return;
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
    if (deps.owner) capturePrior(environmentSessionRoot(registryRoot), ownerRecord.slotId);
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

    const d08Selected = deps.d08FixtureSelection !== undefined;
    const d08Run = d08Runner(deps, runKubectl);
    if (d08Selected) {
      const why = d08AdmissionRefusal({
        deps,
        ownerRecord,
        session,
        processDeps,
      });
      if (why) {
        refuseAndExit(
          [{ id: 'd08-fixture-admission', message: `Cannot launch D08 fixture: ${why}.` }],
          exitFn,
          { slotId: ownerRecord.slotId, phase: 'd08-admission' },
        );
        return;
      }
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

    // Launch-bound namespace UID (first observed under the held lock).
    let boundNamespaceUid = null;
    const parkInput = (reason) => ({
      worktree,
      owner: ownerRecord,
      boundNamespaceUid,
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

    // Ordinary v2 and selected D08: inspect actual inventory under the held
    // lock; retained enabled fixture needs the barrier before any reconcile.
    // Unknown is never absence. Ordinary path only reacts to D08 residue.
    /** @type {{ namespaceUid: string | null, roles: Record<string, any> } | null} */
    let d08Baseline = null;
    // First observed namespace UID is bound under the held lock when no prior
    // UID is recorded; every later read must equal it (replacement refuses).
    boundNamespaceUid =
      session?.d08Fixture?.namespaceUid ??
      ownerRecord.resourceUids?.namespace ??
      null;
    if (deps.owner) {
      const inv = readD08Inventory(ownerRecord, { run: d08Run });
      const lay0 = inspectD08Layout(ownerRecord, inv, boundNamespaceUid);
      if (lay0.ok && lay0.namespaceUid) boundNamespaceUid = lay0.namespaceUid;
      const cls = lay0.ok
        ? classifyD08Inventory(ownerRecord, inv)
        : { ok: false, reason: lay0.reason };
      // Only valid held same-scope metadata may authorize the disable patch.
      const needsBarrier =
        cls.ok && cls.state === 'enabled' && session?.d08Fixture !== undefined;
      let fence = cls;
      if (needsBarrier || (!cls.ok && session?.d08Fixture !== undefined)) {
        const held = session?.d08Fixture;
        fence = d08Barrier({
          deps,
          registryRoot,
          slotLock: slotOperationLock,
          ownerRecord,
          run: d08Run,
          processDeps,
          session,
          expected: held && held.roles && held.phase !== 'disabled'
            ? { namespaceUid: held.namespaceUid, roles: held.roles }
            : null,
        });
      }
      const fenceOk =
        fence.ok && (fence.state === 'disabled' || fence.state === 'absent');
      if (!fenceOk) {
        releaseSlotOperationLock();
        removeLaunchSignalHandlers();
        refuseAndExit(
          [
            {
              id: 'd08-inventory-fence',
              message: `Cannot launch: D08 inventory is not positively disabled (${fence.reason ?? fence.state}); no workload was changed beyond the disable barrier.`,
            },
          ],
          exitFn,
          { slotId: ownerRecord.slotId, phase: 'd08-inventory' },
        );
        return;
      }
      if (fence.state === 'disabled' && session?.d08Fixture !== undefined) {
        // Persist verified disabled metadata before ordinary reconcile.
        const disabled = {
          ...session,
          d08Fixture: {
            ...session.d08Fixture,
            phase: 'disabled',
            roles: {
              api: { ...fence.roles.api },
              web: { ...fence.roles.web },
            },
          },
        };
        if (!writeVerified(environmentSessionRoot(registryRoot), disabled).ok) {
          releaseSlotOperationLock();
          removeLaunchSignalHandlers();
          refuseAndExit(
            [{ id: 'd08-disabled-not-persisted', message: 'Cannot launch: disabled D08 metadata was not persisted.' }],
            exitFn,
            { slotId: ownerRecord.slotId, phase: 'd08-inventory' },
          );
          return;
        }
        session = disabled;
      }
      if (d08Selected) d08Baseline = fence;
    }

    reconcileInFlight = true;
    let slot;
    try {
      slot = await timePhase('reconcile', null, () =>
      reconcile({
        worktree,
        registryRoot,
        owner: ownerRecord,
        launchAdmissionProved: true,
        ...(d08Selected ? { d08ColdZero: true } : {}),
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

    /** @type {{ namespaceUid: string, roles: Record<string, any> } | null} */
    let d08Cold = null;
    if (d08Selected) {
      // Reobserve both roles present, disabled and zero; refuse missing or
      // any residual before an enabled template can exist.
      const inv2 = readD08Inventory(ownerRecord, { run: d08Run });
      const lay2 = inspectD08Layout(ownerRecord, inv2, boundNamespaceUid);
      const seen = lay2.ok
        ? classifyD08Inventory(
            ownerRecord,
            inv2,
            d08Baseline?.state === 'disabled'
              ? { namespaceUid: d08Baseline.namespaceUid, roles: d08Baseline.roles }
              : null,
          )
        : { ok: false, reason: lay2.reason };
      if (
        !seen.ok ||
        seen.state !== 'disabled' ||
        !seen.roles?.api ||
        !seen.roles?.web
      ) {
        await settleLaunchCleanup(
          `d08 cold roles not disabled zero (${seen.reason ?? seen.state})`,
          1,
        );
        return;
      }
      d08Cold = { namespaceUid: seen.namespaceUid, roles: seen.roles };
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
      ...scrubD08Env(process.env),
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
    let tiltEnv = buildApiTiltEnv(buildAgentTiltEnv(baseTiltEnv, agentHandoff), apiHandoff);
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
    let d08Handoff = null;
    /** @type {Record<string, any> | null} */
    let d08Meta = null;
    /** @type {Record<string, any> | null} */
    let priorBase = null;
    if (deps.owner) {
      priorBase = readEnvironmentSession(sessionRoot, ownerRecord.slotId);
      let intent = buildPendingRecord({
        base: priorBase,
        kind: 'tilt',
        owner: ownerRecord,
        worktree,
        startedAt: launchStartedAt,
      });
      if (d08Selected) {
        // launchId is the existing pending attempt; handoff is durable and
        // read back before pending metadata, which is verified before spawn.
        const launchId = intent.pendingSpawn.attemptId;
        const sel = deps.d08FixtureSelection;
        try {
          const frozen = {
            version: 1,
            launchId,
            slotId: ownerRecord.slotId,
            namespace: ownerRecord.namespace,
            namespaceUid: d08Cold.namespaceUid,
            checkoutPath: worktree,
            gamePort,
            tiltPort,
            alphaAccountId: sel.alphaAccountId,
            betaAccountId: sel.betaAccountId,
          };
          const wrote = writeD08Handoff(sessionRoot, frozen);
          d08Handoff = frozen;
          intent = {
            ...intent,
            d08Fixture: {
              version: 1,
              launchId,
              namespaceUid: d08Cold.namespaceUid,
              handoffSha256: wrote.sha256,
              phase: 'pending',
              roles: {
                api: { ...d08Cold.roles.api },
                web: { ...d08Cold.roles.web },
              },
            },
          };
          validateD08SessionFixture(intent, ownerRecord);
          readD08Handoff(sessionRoot, intent, ownerRecord, d08Cold.namespaceUid);
        } catch {
          console.error('D08 handoff not persisted; Tilt not spawned.');
          await settleLaunchCleanup('d08 handoff not persisted', 1);
          return;
        }
        d08Meta = intent.d08Fixture;
        tiltEnv = { ...tiltEnv, [D08_LAUNCH_ENV]: launchId };
      }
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
      pendingRecord = recordPendingChild(sessionRoot, pendingRecord, childIdentity, writeVerified);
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
        if (pendingRecord.d08Fixture) {
          // D08 attempt: never restore an old clean base or unlink; settled
          // child evidence yields a recoverable park-incomplete record.
          restore = d08ParkIncompleteRecord(
            pendingRecord,
            spawnedPid ? childIdentity : null,
          );
        } else if (priorBase) {
          restore = workloadsTouched
            ? { ...priorBase, parked: false, released: false, parkIncomplete: true }
            : priorBase;
        }
        if (!clearOwnPending(sessionRoot, ownerRecord.slotId, attemptId, restore, writeVerified)) {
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
      // Pending evidence carried unchanged into the published record.
      ...(d08Meta ? { d08Fixture: d08Meta } : {}),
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
        persistRoleSession(environmentSessionRoot(registryRoot), candidate);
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
        persistRoleSession(sessionRoot, candidate);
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
      // Same-launch exact observation only after the existing six-role check.
      let d08Status = null;
      /** @type {Record<string, any> | null} */
      let d08ObservedSession = null;
      const d08Observe = (/** @type {Record<string, any>} */ sess) =>
        (deps.observeD08Ready ?? observeD08Ready)({
          owner: ownerRecord,
          session: sess,
          handoff: d08Handoff,
          run: d08Run,
          resolveImageIds:
            deps.resolveDevImageConfigIds ?? resolveDevImageConfigIds,
          observeProcess:
            deps.d08ObserveProcess ??
            ((s) =>
              observeProcessIncarnation(
                { pid: s.pid, processStartTicks: s.processStartTicks },
                processDeps,
              )),
        });
      if (d08Meta && assessment.ok) {
        const read = readEnvironmentSessionState(sessionRoot, ownerRecord.slotId);
        if (read.state === 'present' && !read.pending) d08ObservedSession = read.session;
        d08Status =
          read.state === 'present' && !read.pending && incarnationOf(read.session)
            ? (deps.observeD08Ready ?? observeD08Ready)({
                owner: ownerRecord,
                session: read.session,
                handoff: d08Handoff,
                run: d08Run,
                resolveImageIds:
                  deps.resolveDevImageConfigIds ?? resolveDevImageConfigIds,
                observeProcess:
                  deps.d08ObserveProcess ??
                  ((s) =>
                    observeProcessIncarnation(
                      { pid: s.pid, processStartTicks: s.processStartTicks },
                      processDeps,
                    )),
              })
            : { ok: false, reason: 'session-not-current' };
      } else if (d08Meta) {
        d08Status = { ok: false, reason: 'six-roles-not-ready' };
      }
      if (
        assessment.ok &&
        (!agentStatus || agentStatus.ok) &&
        (!apiStatus || apiStatus.ready === true) &&
        (!d08Status || d08Status.ok)
      ) {
        if (d08Status) {
          // Baseline UIDs are immutable for this launch; persist active only
          // through verified write of the same-launch record.
          const read = readEnvironmentSessionState(sessionRoot, ownerRecord.slotId);
          // Fresh exact reobservation immediately before the active write: the
          // same session bytes, and the same serving graph (roles and Pods).
          let reobserved = null;
          if (
            read.state === 'present' &&
            !read.pending &&
            d08ObservedSession !== null &&
            JSON.stringify(read.session) === JSON.stringify(d08ObservedSession)
          ) {
            try {
              reobserved = d08Observe(read.session);
            } catch {
              reobserved = null;
            }
          }
          const stableGraph =
            reobserved !== null &&
            reobserved.ok === true &&
            JSON.stringify([reobserved.roles, reobserved.pods ?? null]) ===
              JSON.stringify([d08Status.roles, d08Status.pods ?? null]);
          if (!stableGraph) {
            startupFailure = 'd08 serving graph or session drifted before active write';
            break;
          }
          const sameRoles =
            d08Status.roles.api.uid === d08Meta.roles.api.uid &&
            d08Status.roles.web.uid === d08Meta.roles.web.uid;
          const activeRecord =
            read.state === 'present' && !read.pending && incarnationOf(read.session)
              ? {
                  ...read.session,
                  d08Fixture: {
                    ...d08Meta,
                    phase: 'active',
                    roles: {
                      api: { ...d08Status.roles.api },
                      web: { ...d08Status.roles.web },
                    },
                  },
                }
              : null;
          if (
            !sameRoles ||
            !activeRecord ||
            !writeVerified(sessionRoot, activeRecord).ok
          ) {
            startupFailure = 'd08 active generation not persisted';
            break;
          }
          activeSessionRecord = activeRecord;
          sessionRecord.d08Fixture = activeRecord.d08Fixture;
        }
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
        ...(d08Status && !d08Status.ok ? [`d08:${d08Status.reason}`] : []),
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
        // Exact-prior chain for this transaction, under its own held lock.
        let fwdPrior = { state: 'present', rawText: read.rawText };
        const fwdWrite = (root, record, opts = {}) => {
          if (!deps.owner) return writeVerifiedRaw(root, record, opts);
          const r = writeVerifiedRaw(root, record, {
            ...opts,
            expectedPrior: fwdPrior,
            slotLock: lock,
          });
          if (r?.ok === true) {
            const back = readEnvironmentSessionState(root, String(record.slotId));
            fwdPrior =
              back.state === 'present'
                ? { state: 'present', rawText: back.rawText }
                : { state: 'missing' };
            launchPrior = fwdPrior;
          }
          return r;
        };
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
        if (!fwdWrite(sessionRoot, intent).ok) {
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
          return clearOwnPending(sessionRoot, ownerRecord.slotId, attemptId, base, fwdWrite)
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
          }) && clearOwnPending(sessionRoot, ownerRecord.slotId, attemptId, base, fwdWrite)
            ? { state: 'no-child' }
            : { state: 'refused', reason: 'rollback-incomplete' };
        if (!identity || exited) return settleAndRestore();
        const withChild = recordPendingChild(sessionRoot, intent, identity, fwdWrite);
        void withChild;
        const merged = { ...base, forwardPid: identity.pid, forwardStartTicks: identity.processStartTicks };
        let ok = false;
        try {
          ok = fwdWrite(sessionRoot, merged, { replacePendingAttemptId: attemptId }).ok === true;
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
            const identity = makeD08NamespaceIdentity({ deps });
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
                makeD08FencedScale({ deps, owner: actual, identity }),
              readDesiredReplicas:
                deps.readDesiredReplicas ??
                ((namespace) => readDevSlotDesiredReplicas(namespace)),
              portOccupied:
                deps.portOccupied ??
                ((ports) => observeOwnedLoopbackPortsSync(ports)),
              slotLock,
              d08Preflight: makeD08ParkPreflight({ deps: deps, identity }),
              d08Custody: makeD08Custody({
                registryRoot,
                slotLock,
                processDeps: {
                  pidAlive: deps.pidAlive ?? pidAlive,
                  readStartTicks:
                    deps.readStartTicks ??
                    ((pid) => readProcessStartTicks(pid)),
                },
                identity,
              }),
              d08Barrier: makeD08ParkBarrier({
                registryRoot,
                slotLock,
                processDeps: {
                  pidAlive: deps.pidAlive ?? pidAlive,
                  readStartTicks:
                    deps.readStartTicks ??
                    ((pid) => readProcessStartTicks(pid)),
                },
                deps,
                identity,
              }),
              d08Cleanup: makeD08HandoffCleanup({ registryRoot, deps }),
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
