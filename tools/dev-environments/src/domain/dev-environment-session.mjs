import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { writeDevSessionJsonAtomically } from './dev-session-json.mjs';
import { isAbsolute, join, resolve } from 'node:path';
import {
  assessOwnedProcess,
  observeProcessIncarnation,
} from './dev-process-identity.mjs';
import {
  DEV_CLUSTER_NAME,
  deriveDevNamespace,
  isAllocatorRefusal,
  readRegistryJson,
  refusal,
  acquireSlotOperationLock,
} from './dev-worktree-registry.mjs';
import {
  isCanonicalUuid,
  validateAgentWorkerReceiptBinding,
  validateAgentWorkerRecord,
} from './dev-agent-worker.mjs';
import {
  validateApiFoundationBinding,
  validateApiFoundationRecord,
  validateApiFoundationWorkerBinding,
} from './dev-api-foundation.mjs';
import {
  readD08SelectionFile,
  validateD08SessionFixture,
} from './d08-fixture.mjs';
import {
  allocateIndependentEnvironment,
  getDefaultEnvironment,
  getEnvironment,
} from './dev-worktree-allocator.mjs';

export { isAllocatorRefusal };

/**
 * Ignored machine-local session store, keyed by environment id.
 *
 * @param {string} registryRoot
 */
export function environmentSessionRoot(registryRoot) {
  return join(resolve(registryRoot), '..', 'dev-environment-sessions');
}

/**
 * @param {string} sessionRoot
 * @param {string} slotId
 */
export function environmentSessionPath(sessionRoot, slotId) {
  return join(sessionRoot, `${slotId}.json`);
}

export const AGENT_COMMANDS = Object.freeze([
  'agent-submit',
  'agent-reconcile',
  'agent-get',
]);

/** Explicit API-foundation operator verbs (API-E1-16 T03); no flags, Pod or URL selection. */
export const API_COMMANDS = Object.freeze([
  'api-submit',
  'api-reconcile',
  'api-get',
]);
const isOperatorCommand = (value) =>
  AGENT_COMMANDS.includes(value) || API_COMMANDS.includes(value);

/**
 * Parse the optional agent-worker selection flags into the inert selection
 * value T03-T06 consume:
 * `{ enabled: true, replicas: 1 | 2, memoryProfile: 'lean' | 'fallback',
 *    replicasExplicit: boolean, memoryExplicit: boolean }`.
 * Absent opt-in yields no selection; no elevated default exists.
 *
 * @param {{ optIn: boolean, replicas: string | null, memory: string | null }} flags
 * @param {string} command
 */
function buildAgentWorkerSelection(flags, command) {
  const { optIn, replicas, memory } = flags;
  if (!optIn) {
    if (replicas !== null || memory !== null) {
      throw refusal(
        'invalid-arguments',
        '--agent-worker-replicas and --agent-worker-memory require --agent-worker.',
      );
    }
    return null;
  }
  if (command !== 'up' && command !== 'new') {
    throw refusal(
      'invalid-arguments',
      `--agent-worker options are accepted only for up or new, not ${command}.`,
    );
  }
  if (replicas !== null && replicas !== '2') {
    throw refusal(
      'invalid-arguments',
      '--agent-worker-replicas accepts only 2.',
    );
  }
  if (memory !== null && memory !== 'fallback') {
    throw refusal(
      'invalid-arguments',
      '--agent-worker-memory accepts only fallback.',
    );
  }
  return Object.freeze({
    enabled: true,
    replicas: replicas === null ? 1 : 2,
    memoryProfile: memory === null ? 'lean' : 'fallback',
    replicasExplicit: replicas !== null,
    memoryExplicit: memory !== null,
  });
}

/**
 * Parse the optional API-foundation selection (API-E1-10 T03). Inert value
 * `{ enabled: true, replicas: 1 | 3, replicasExplicit: boolean }`; absent
 * opt-in yields no selection and no default exists. Valid only for an
 * explicit `up` that also selects exactly one Worker replica.
 *
 * @param {{ optIn: boolean, replicas: string | null }} flags
 * @param {string} command
 * @param {ReturnType<typeof buildAgentWorkerSelection>} agentWorker
 */
function buildApiFoundationSelection(flags, command, agentWorker) {
  const { optIn, replicas } = flags;
  if (!optIn) {
    if (replicas !== null) {
      throw refusal(
        'invalid-arguments',
        '--api-foundation-replicas requires --api-foundation.',
      );
    }
    return null;
  }
  if (command !== 'up') {
    throw refusal(
      'invalid-arguments',
      '--api-foundation is accepted only for up of an attached slot.',
    );
  }
  if (!agentWorker) {
    throw refusal(
      'invalid-arguments',
      '--api-foundation requires --agent-worker.',
    );
  }
  if (agentWorker.replicas !== 1) {
    throw refusal(
      'invalid-arguments',
      '--api-foundation requires exactly one Worker replica.',
    );
  }
  if (replicas !== null && replicas !== '3') {
    throw refusal(
      'invalid-arguments',
      '--api-foundation-replicas accepts only 3.',
    );
  }
  return Object.freeze({
    enabled: true,
    replicas: replicas === null ? 1 : 3,
    replicasExplicit: replicas !== null,
  });
}

/**
 * @param {string[]} argv
 */
export function parseDevCliArgs(argv) {
  const args = argv.slice(2);
  /** @type {string} */
  let command = 'up';
  /** @type {string | null} */
  let instance = null;
  let sawCommand = false;
  let optIn = false;
  /** @type {string | null} */
  let replicas = null;
  /** @type {string | null} */
  let memory = null;
  let apiOptIn = false;
  /** @type {string | null} */
  let apiReplicas = null;
  /** @type {string | null} */
  let d08FixtureFile = null;
  /** @type {string[]} */
  const positionals = [];
  for (let index = 0; index < args.length; index += 1) {
    const arg = args[index];
    if (arg === '--') continue;
    if (arg === '--agent-worker') {
      if (optIn)
        throw refusal(
          'conflicting-arguments',
          '--agent-worker was provided more than once.',
        );
      optIn = true;
      continue;
    }
    if (arg === '--d08-fixture-file') {
      const value = args[index + 1];
      if (!value || !isAbsolute(value)) {
        throw refusal(
          'invalid-arguments',
          '--d08-fixture-file requires an absolute path.',
        );
      }
      if (d08FixtureFile !== null)
        throw refusal(
          'conflicting-arguments',
          '--d08-fixture-file was provided more than once.',
        );
      d08FixtureFile = value;
      index += 1;
      continue;
    }
    if (arg === '--api-foundation') {
      if (apiOptIn)
        throw refusal(
          'conflicting-arguments',
          '--api-foundation was provided more than once.',
        );
      apiOptIn = true;
      continue;
    }
    if (arg === '--api-foundation-replicas') {
      const value = args[index + 1];
      if (!value || value.startsWith('-')) {
        throw refusal('invalid-arguments', `${arg} requires a value.`);
      }
      if (apiReplicas !== null)
        throw refusal(
          'conflicting-arguments',
          `${arg} was provided more than once.`,
        );
      apiReplicas = value;
      index += 1;
      continue;
    }
    if (arg === '--agent-worker-replicas' || arg === '--agent-worker-memory') {
      const value = args[index + 1];
      if (!value || value.startsWith('-')) {
        throw refusal('invalid-arguments', `${arg} requires a value.`);
      }
      const isReplicas = arg === '--agent-worker-replicas';
      if ((isReplicas ? replicas : memory) !== null)
        throw refusal(
          'conflicting-arguments',
          `${arg} was provided more than once.`,
        );
      if (isReplicas) replicas = value;
      else memory = value;
      index += 1;
      continue;
    }
    if (arg === '--instance') {
      const value = args[index + 1];
      if (!value || value.startsWith('-')) {
        throw refusal(
          'invalid-arguments',
          '--instance requires an environment id.',
        );
      }
      if (instance)
        throw refusal(
          'conflicting-arguments',
          '--instance was provided more than once.',
        );
      instance = value;
      index += 1;
      continue;
    }
    if (arg.startsWith('-')) {
      throw refusal('invalid-arguments', `Unknown argument: ${arg}`);
    }
    if (
      arg !== 'status' &&
      arg !== 'stop' &&
      arg !== 'new' &&
      arg !== 'reserve' &&
      arg !== 'attach' &&
      !isOperatorCommand(arg)
    ) {
      if (sawCommand && isOperatorCommand(command)) {
        positionals.push(arg);
        continue;
      }
      throw refusal('invalid-arguments', `Unknown command: ${arg}`);
    }
    if (sawCommand)
      throw refusal(
        'conflicting-arguments',
        'Only one dev command is allowed.',
      );
    command = arg;
    sawCommand = true;
  }
  if (command === 'new' && instance) {
    throw refusal(
      'conflicting-arguments',
      'dev:new allocates an id; do not also pass --instance.',
    );
  }
  if (command === 'reserve' && instance) {
    throw refusal(
      'conflicting-arguments',
      'dev:reserve does not accept --instance.',
    );
  }
  if (command === 'attach' && !instance) {
    throw refusal('invalid-arguments', 'dev:attach requires --instance.');
  }
  if (d08FixtureFile !== null) {
    if (command !== 'up' || sawCommand) {
      throw refusal(
        'invalid-arguments',
        '--d08-fixture-file is accepted only for up.',
      );
    }
    if (!instance) {
      throw refusal(
        'invalid-arguments',
        '--d08-fixture-file requires --instance.',
      );
    }
    if (
      optIn ||
      apiOptIn ||
      replicas !== null ||
      memory !== null ||
      apiReplicas !== null
    ) {
      throw refusal(
        'conflicting-arguments',
        '--d08-fixture-file does not accept optional Worker or API flags.',
      );
    }
  }
  const agentWorker = buildAgentWorkerSelection(
    { optIn, replicas, memory },
    command,
  );
  const apiFoundation = buildApiFoundationSelection(
    { optIn: apiOptIn, replicas: apiReplicas },
    command,
    agentWorker,
  );
  const parsed = /** @type {Record<string, unknown>} */ ({ command, instance });
  if (agentWorker) parsed.agentWorker = agentWorker;
  if (apiFoundation) parsed.apiFoundation = apiFoundation;
  if (d08FixtureFile !== null) parsed.d08FixtureFile = d08FixtureFile;
  if (AGENT_COMMANDS.includes(command)) {
    if (!instance) {
      throw refusal('invalid-arguments', `${command} requires --instance.`);
    }
    if (positionals.length < 1 || positionals.length > 2) {
      throw refusal(
        'invalid-arguments',
        `${command} requires UUID and an optional RUN_UUID.`,
      );
    }
    for (const value of positionals) {
      if (!isCanonicalUuid(value)) {
        throw refusal(
          'invalid-arguments',
          `${command} arguments must be canonical UUIDs.`,
        );
      }
    }
    parsed.agentArgs = Object.freeze({
      uuid: positionals[0],
      runUuid: positionals[1] ?? null,
    });
  }
  if (API_COMMANDS.includes(command)) {
    if (!instance) {
      throw refusal('invalid-arguments', `${command} requires --instance.`);
    }
    const wantsRun = command === 'api-get';
    if (positionals.length !== (wantsRun ? 2 : 1)) {
      throw refusal(
        'invalid-arguments',
        wantsRun
          ? `${command} requires exactly MISSION_UUID and RUN_UUID.`
          : `${command} requires exactly MISSION_UUID.`,
      );
    }
    for (const value of positionals) {
      if (!isCanonicalUuid(value)) {
        throw refusal(
          'invalid-arguments',
          `${command} arguments must be canonical UUIDs.`,
        );
      }
    }
    parsed.apiArgs = Object.freeze({
      uuid: positionals[0],
      runUuid: positionals[1] ?? null,
    });
  }
  return /** @type {{ command: string, instance: string | null, agentWorker?: ReturnType<typeof buildAgentWorkerSelection>, apiFoundation?: ReturnType<typeof buildApiFoundationSelection>, d08FixtureFile?: string, agentArgs?: { uuid: string, runUuid: string | null }, apiArgs?: { uuid: string, runUuid: string | null } }} */ (
    parsed
  );
}

/**
 * @param {string} registryRoot
 * @param {string} slotId
 */
function ownerFromEitherRegistry(registryRoot, slotId) {
  const raw = readRegistryJson(registryRoot);
  if (!raw) throw refusal('registry-corrupt', 'Dev registry is missing.');
  if (raw.version === 2) return getEnvironment(registryRoot, slotId);
  if (raw.version !== 1)
    throw refusal(
      'registry-version',
      `Unsupported registry version: ${raw.version}`,
    );
  const match = Object.values(raw.ownersByWorktree).find(
    (record) => record.slotId === slotId,
  );
  if (!match)
    throw refusal('unknown-environment', `Unknown environment id: ${slotId}`);
  return match;
}

/**
 * @param {string} registryRoot
 * @param {string} checkout
 */
function defaultFromEitherRegistry(registryRoot, checkout) {
  const raw = readRegistryJson(registryRoot);
  if (!raw) return null;
  if (raw.version === 2) return getDefaultEnvironment(registryRoot, checkout);
  const record = raw.ownersByWorktree?.[resolve(checkout)];
  return record ?? null;
}

/**
 * @param {{
 *   command: 'up' | 'status' | 'stop' | 'new',
 *   instance: string | null,
 *   agentWorker?: { enabled: true, replicas: 1 | 2, memoryProfile: 'lean' | 'fallback' } | null,
 *   apiFoundation?: { enabled: true, replicas: 1 | 3 } | null,
 *   d08FixtureFile?: string | null,
 *   worktree: string,
 *   registryRoot: string,
 *   allocate?: typeof allocateIndependentEnvironment,
 *   processDeps?: { pidAlive: (pid: number) => boolean, readStartTicks: (pid: number) => string | null },
 * }} input
 */
export function resolveDevEnvironmentSelection(input) {
  if (input.d08FixtureFile) return resolveD08Selection(input);
  const selected = resolveBaseSelection(input);
  const agentWorker = input.agentWorker ?? null;
  const apiFoundation = input.apiFoundation ?? null;
  if (apiFoundation && (!agentWorker || agentWorker.replicas !== 1)) {
    throw refusal(
      'api-foundation-worker',
      '--api-foundation requires --agent-worker with exactly one replica.',
    );
  }
  if (!agentWorker) return selected;
  const raw = readRegistryJson(input.registryRoot);
  if (raw?.version !== 2) {
    throw refusal(
      'agent-worker-registry-version',
      '--agent-worker requires registry v2; v1 slots are not migrated.',
    );
  }
  if (selected.action !== 'up' || !selected.record) {
    throw refusal(
      'agent-worker-command',
      '--agent-worker is accepted only for up or new.',
    );
  }
  if (apiFoundation) {
    if (
      input.command !== 'up' ||
      selected.allocatedNew ||
      !selected.record ||
      selected.record.worktreePath === null ||
      selected.record.worktreePath === undefined
    ) {
      throw refusal(
        'api-foundation-command',
        '--api-foundation is accepted only for up of an attached slot.',
      );
    }
    return { ...selected, agentWorker, apiFoundation };
  }
  return { ...selected, agentWorker };
}

/**
 * Validates the D08 route before resolveBaseSelection (which can allocate);
 * no mutation here. Parked/process/lease proof remains lifecycle's.
 *
 * @param {Parameters<typeof resolveDevEnvironmentSelection>[0]} input
 */
function resolveD08Selection(input) {
  if (
    input.command !== 'up' ||
    !input.instance ||
    input.agentWorker ||
    input.apiFoundation
  ) {
    throw refusal(
      'd08-fixture-command',
      '--d08-fixture-file is accepted only for up of an explicit attached slot without optional roles.',
    );
  }
  if (readRegistryJson(input.registryRoot)?.version !== 2) {
    throw refusal(
      'd08-fixture-registry-version',
      '--d08-fixture-file requires registry v2.',
    );
  }
  const selected = resolveBaseSelection({ ...input, d08FixtureFile: null });
  if (
    selected.action !== 'up' ||
    selected.allocatedNew ||
    selected.allocatedDefault ||
    !selected.record ||
    selected.record.worktreePath === null ||
    selected.record.worktreePath === undefined
  ) {
    throw refusal(
      'd08-fixture-command',
      '--d08-fixture-file is accepted only for up of an explicit attached slot.',
    );
  }
  const d08Fixture = readD08SelectionFile(
    input.d08FixtureFile,
    selected.record.slotId,
  );
  return { ...selected, d08Fixture };
}

/** @param {Parameters<typeof resolveDevEnvironmentSelection>[0]} input */
function resolveBaseSelection(input) {
  const checkout = resolve(input.worktree);
  const raw = readRegistryJson(input.registryRoot);
  if (input.agentWorker && raw?.version !== 2) {
    throw refusal(
      'agent-worker-registry-version',
      '--agent-worker requires registry v2; v1 slots are not migrated.',
    );
  }
  if (input.apiFoundation && raw?.version !== 2) {
    throw refusal(
      'api-foundation-registry-version',
      '--api-foundation requires registry v2; v1 slots are not migrated.',
    );
  }
  if (input.apiFoundation && input.command === 'new') {
    throw refusal(
      'api-foundation-command',
      '--api-foundation is accepted only for up of an attached slot.',
    );
  }
  if (input.command === 'new') {
    if (!raw || raw.version !== 2) {
      throw refusal(
        'registry-version',
        'dev:new requires registry v2 and does not migrate it.',
      );
    }
    const allocate = input.allocate ?? allocateIndependentEnvironment;
    const record = allocate(checkout, input.registryRoot);
    return { action: 'up', record, checkout, allocatedNew: true };
  }
  if (input.instance) {
    const record = ownerFromEitherRegistry(input.registryRoot, input.instance);
    if (record.worktreePath === null) {
      throw refusal(
        'unattached-environment',
        `${record.slotId} is not attached to this checkout.`,
      );
    }
    const bound = resolve(String(record.worktreePath));
    if (bound !== checkout) {
      throw refusal(
        'foreign-checkout',
        `${record.slotId} belongs to another checkout.`,
      );
    }
    return {
      action: input.command,
      record,
      checkout,
    };
  }
  if (raw?.version === 2 && input.command === 'up') {
    const existing = getDefaultEnvironment(input.registryRoot, checkout);
    if (existing) return { action: 'up', record: existing, checkout };
    const allocate = input.allocate ?? allocateIndependentEnvironment;
    const record = allocate(checkout, input.registryRoot, {
      setAsDefault: true,
    });
    return { action: 'up', record, checkout, allocatedDefault: true };
  }
  const record = defaultFromEitherRegistry(input.registryRoot, checkout);
  if (raw?.version === 2 && !record) {
    throw refusal(
      'missing-default',
      'This checkout has no v2 default environment.',
    );
  }
  return { action: input.command, record, checkout };
}

/**
 * PID to signal for the selected environment. A stale, unverified, foreign or
 * pending-spawn PID is not returned. v2 registries use the shared exact
 * owner/session gate; the v1 route keeps the legacy PID/start-time check.
 *
 * @param {string} registryRoot
 * @param {{ slotId: string }} owner
 * @param {{ pidAlive: (pid: number) => boolean, readStartTicks: (pid: number) => string | null }} processDeps
 */
export function ownedEnvironmentSessionPid(registryRoot, owner, processDeps) {
  const session = readEnvironmentSession(
    environmentSessionRoot(registryRoot),
    owner.slotId,
  );
  if (!session) return null;
  if (hasPendingSpawn(session)) return null;
  if (readRegistryJson(registryRoot)?.version === 2) {
    const observed = observeV2SessionOwnership({
      owner,
      session,
      processDeps,
      // PID targeting needs no launch timestamp; exec consumers keep it required.
      requireIncarnation: false,
    });
    return observed.state === 'active' && observed.tilt.state === 'owned'
      ? Number(session.pid)
      : null;
  }
  const ownership = assessOwnedProcess(session, processDeps);
  return ownership.owned ? Number(session.pid) : null;
}

const SESSION_AGENT_KEYS = [
  'binding',
  'deploymentUid',
  'desiredReplicas',
  'generation',
  'memoryProfile',
];

/**
 * Strict shape of an optional session-selected optional-worker binding.
 * Absent (undefined) is valid and means no optional selection.
 *
 * @param {unknown} value
 * @param {string} slotId
 */
export function validateSessionAgentWorker(value, slotId) {
  if (value === undefined) return null;
  const bad = (/** @type {string} */ why) =>
    refusal('corrupt-session', `Session for ${slotId} agentWorker ${why}.`);
  if (!value || typeof value !== 'object' || Array.isArray(value))
    throw bad('must be an object');
  const v = /** @type {Record<string, any>} */ (value);
  const keys = Object.keys(v).sort();
  if (
    keys.length !== SESSION_AGENT_KEYS.length ||
    keys.some((k, i) => k !== SESSION_AGENT_KEYS[i])
  )
    throw bad(`must contain exactly ${SESSION_AGENT_KEYS.join(', ')}`);
  if (!isCanonicalUuid(v.deploymentUid)) throw bad('deploymentUid is invalid');
  if (!Number.isInteger(v.generation) || v.generation < 1)
    throw bad('generation is invalid');
  if (v.desiredReplicas !== 1 && v.desiredReplicas !== 2)
    throw bad('desiredReplicas is invalid');
  if (v.memoryProfile !== 'lean' && v.memoryProfile !== 'fallback')
    throw bad('memoryProfile is invalid');
  try {
    validateAgentWorkerReceiptBinding(v.binding);
  } catch {
    throw bad('binding is invalid');
  }
  return v;
}

/**
 * Optional session-selected binding must match the durable record exactly.
 * Never inferred from env; a session selection without a matching record is
 * a refusal, and no session selection is valid for any record.
 *
 * @param {{ slotId?: unknown, agentWorker?: unknown } | null} session
 * @param {{ slotId: string, agentWorker?: unknown } | null} owner
 */
export function assertSessionAgentWorkerMatchesRecord(session, owner) {
  if (!session || session.agentWorker === undefined) return null;
  if (!owner || session.slotId !== owner.slotId) {
    throw refusal(
      'agent-worker-session-slot',
      'Session agent-worker selection belongs to another slot.',
    );
  }
  const selected = validateSessionAgentWorker(
    session.agentWorker,
    owner.slotId,
  );
  let record;
  try {
    record = validateAgentWorkerRecord(owner.agentWorker ?? null);
  } catch {
    throw refusal(
      'agent-worker-session-mismatch',
      'Session agent-worker selection has no valid durable record.',
    );
  }
  if (
    !selected ||
    (record.phase !== 'activation-pending' && record.phase !== 'active') ||
    record.deploymentUid !== selected.deploymentUid ||
    record.desiredReplicas !== selected.desiredReplicas ||
    record.memoryProfile !== selected.memoryProfile ||
    JSON.stringify(record.binding) !== JSON.stringify(selected.binding)
  ) {
    throw refusal(
      'agent-worker-session-mismatch',
      'Session agent-worker selection does not match the durable record.',
    );
  }
  return selected;
}

/**
 * Status/stop consume the retained durable record, never CLI flags.
 *
 * @param {{ agentWorker?: unknown } | null} owner
 */
export function retainedAgentWorkerSelection(owner) {
  if (!owner || owner.agentWorker === undefined) return null;
  return validateAgentWorkerRecord(owner.agentWorker);
}

const SESSION_API_KEYS = [
  'binding',
  'deploymentUid',
  'desiredReplicas',
  'generation',
  'workerBinding',
];

/**
 * Strict shape of an optional session-selected API-foundation binding.
 * Absent (undefined) is valid and means no API selection.
 *
 * @param {unknown} value
 * @param {string} slotId
 */
export function validateSessionApiFoundation(value, slotId) {
  if (value === undefined) return null;
  const bad = (/** @type {string} */ why) =>
    refusal('corrupt-session', `Session for ${slotId} apiFoundation ${why}.`);
  if (!value || typeof value !== 'object' || Array.isArray(value))
    throw bad('must be an object');
  const v = /** @type {Record<string, any>} */ (value);
  const keys = Object.keys(v).sort();
  if (
    keys.length !== SESSION_API_KEYS.length ||
    keys.some((k, i) => k !== SESSION_API_KEYS[i])
  )
    throw bad(`must contain exactly ${SESSION_API_KEYS.join(', ')}`);
  if (!isCanonicalUuid(v.deploymentUid)) throw bad('deploymentUid is invalid');
  if (!Number.isInteger(v.generation) || v.generation < 1)
    throw bad('generation is invalid');
  if (v.desiredReplicas !== 1 && v.desiredReplicas !== 3)
    throw bad('desiredReplicas is invalid');
  try {
    validateApiFoundationBinding(v.binding);
  } catch {
    throw bad('binding is invalid');
  }
  try {
    validateApiFoundationWorkerBinding(v.workerBinding);
  } catch {
    throw bad('workerBinding is invalid');
  }
  return v;
}

/**
 * Session-selected API binding must match the durable record exactly. A
 * session selection without a matching activation-pending/active record is a
 * refusal; no session selection is valid for any record.
 *
 * @param {{ slotId?: unknown, apiFoundation?: unknown } | null} session
 * @param {{ slotId: string, apiFoundation?: unknown } | null} owner
 */
export function assertSessionApiFoundationMatchesRecord(session, owner) {
  if (!session || session.apiFoundation === undefined) return null;
  if (!owner || session.slotId !== owner.slotId) {
    throw refusal(
      'api-foundation-session-slot',
      'Session API-foundation selection belongs to another slot.',
    );
  }
  const selected = validateSessionApiFoundation(
    session.apiFoundation,
    owner.slotId,
  );
  let record;
  try {
    record = validateApiFoundationRecord(owner.apiFoundation ?? null);
  } catch {
    throw refusal(
      'api-foundation-session-mismatch',
      'Session API-foundation selection has no valid durable record.',
    );
  }
  if (
    !selected ||
    (record.phase !== 'activation-pending' && record.phase !== 'active') ||
    record.deploymentUid !== selected.deploymentUid ||
    record.desiredReplicas !== selected.desiredReplicas ||
    JSON.stringify(sortedJson(record.binding)) !==
      JSON.stringify(sortedJson(selected.binding)) ||
    JSON.stringify(sortedJson(record.workerBinding)) !==
      JSON.stringify(sortedJson(selected.workerBinding))
  ) {
    throw refusal(
      'api-foundation-session-mismatch',
      'Session API-foundation selection does not match the durable record.',
    );
  }
  return selected;
}

/** @param {any} v @returns {any} key-sorted deep copy */
function sortedJson(v) {
  if (Array.isArray(v)) return v.map(sortedJson);
  if (v && typeof v === 'object') {
    /** @type {Record<string, any>} */
    const out = {};
    for (const k of Object.keys(v).sort()) out[k] = sortedJson(v[k]);
    return out;
  }
  return v;
}

/**
 * Status/stop consume the retained durable record, never CLI flags. A record
 * that is present but not selected by the session stays explicit
 * (`selected: false`), never silently absent. Absent record yields null.
 *
 * @param {{ slotId?: string, apiFoundation?: unknown } | null} owner
 * @param {{ apiFoundation?: unknown } | null} [session]
 * @returns {{ record: any, selected: boolean } | null}
 */
export function retainedApiFoundationSelection(owner, session = null) {
  if (!owner || owner.apiFoundation === undefined) return null;
  if (owner.apiFoundation === null) return null;
  const record = validateApiFoundationRecord(owner.apiFoundation);
  const selectedUid = /** @type {any} */ (session?.apiFoundation)
    ?.deploymentUid;
  return {
    record,
    selected:
      record.deploymentUid !== null && selectedUid === record.deploymentUid,
  };
}

/**
 * @param {unknown} session
 * @returns {boolean}
 */
export function hasPendingSpawn(session) {
  return (
    !!session &&
    typeof session === 'object' &&
    Object.hasOwn(session, 'pendingSpawn') &&
    /** @type {Record<string, unknown>} */ (session).pendingSpawn !== undefined
  );
}

const PENDING_KEYS = [
  'attemptId',
  'child',
  'format',
  'kind',
  'prior',
  'scope',
  'startedAt',
];
const PENDING_SCOPE_KEYS = [
  'checkoutPath',
  'cluster',
  'gamePort',
  'namespace',
  'slotId',
  'tiltPort',
];
const CANONICAL_TICKS = /^(0|[1-9][0-9]*)$/;

const isPlainObject = (/** @type {unknown} */ v) =>
  !!v && typeof v === 'object' && !Array.isArray(v);

const sameKeys = (
  /** @type {object} */ value,
  /** @type {string[]} */ keys,
) => {
  const actual = Object.keys(value).sort();
  return actual.length === keys.length && actual.every((k, i) => k === keys[i]);
};

/**
 * Strict validation of the durable pre-spawn intent (EXECUTION 1.1) against
 * the session record that carries it. Returns the intent; throws a
 * `corrupt-session` refusal for any malformed, foreign or inconsistent shape.
 * An optional owner pins the scope to the attached owner exactly.
 *
 * @param {Record<string, any>} session
 * @param {{ slotId: string, worktreePath: string | null, cluster?: string, namespace: string, ports: { game: number, tilt: number } } | null} [owner]
 */
export function validatePendingSpawn(session, owner = null) {
  const slotId = String(session?.slotId);
  const bad = (/** @type {string} */ why) =>
    refusal('corrupt-session', `Session for ${slotId} pendingSpawn ${why}.`);
  const p = session?.pendingSpawn;
  if (!isPlainObject(p)) throw bad('must be an object');
  if (!sameKeys(p, PENDING_KEYS))
    throw bad(`must contain exactly ${PENDING_KEYS.join(', ')}`);
  if (p.format !== 1) throw bad('format is invalid');
  if (!isCanonicalUuid(p.attemptId)) throw bad('attemptId is invalid');
  if (p.kind !== 'tilt' && p.kind !== 'forward') throw bad('kind is invalid');
  if (p.prior !== 'absent' && p.prior !== 'existing')
    throw bad('prior is invalid');
  if (typeof p.startedAt !== 'string' || Number.isNaN(Date.parse(p.startedAt)))
    throw bad('startedAt is invalid');
  const scope = p.scope;
  if (!isPlainObject(scope) || !sameKeys(scope, PENDING_SCOPE_KEYS))
    throw bad('scope is invalid');
  if (
    scope.cluster !== DEV_CLUSTER_NAME ||
    scope.slotId !== session.slotId ||
    scope.namespace !== session.namespace ||
    scope.checkoutPath !== session.checkoutPath ||
    typeof scope.checkoutPath !== 'string' ||
    !isAbsolute(scope.checkoutPath) ||
    scope.gamePort !== session.gamePort ||
    scope.tiltPort !== session.tiltPort ||
    !Number.isInteger(scope.gamePort) ||
    !Number.isInteger(scope.tiltPort)
  )
    throw bad('scope does not match the session');
  if (
    owner &&
    (scope.slotId !== owner.slotId ||
      scope.namespace !== owner.namespace ||
      scope.cluster !== owner.cluster ||
      scope.checkoutPath !== owner.worktreePath ||
      scope.gamePort !== owner.ports?.game ||
      scope.tiltPort !== owner.ports?.tilt)
  )
    throw bad('scope does not match the owner');
  const c = p.child;
  if (c !== null) {
    if (
      !isPlainObject(c) ||
      !sameKeys(c, ['pid', 'processStartTicks']) ||
      !Number.isInteger(c.pid) ||
      c.pid <= 0 ||
      typeof c.processStartTicks !== 'string' ||
      !CANONICAL_TICKS.test(c.processStartTicks)
    )
      throw bad('child is invalid');
  }
  if (p.kind === 'forward') {
    if (p.prior !== 'existing') throw bad('forward requires an existing base');
    if (
      !Number.isInteger(session.pid) ||
      session.pid <= 0 ||
      typeof session.processStartTicks !== 'string' ||
      !CANONICAL_TICKS.test(session.processStartTicks) ||
      p.startedAt !== session.startedAt
    )
      throw bad('forward requires the exact Tilt base incarnation');
  }
  if (p.prior === 'absent') {
    if (p.kind !== 'tilt') throw bad('absent base requires kind tilt');
    if (
      session.pid !== null ||
      session.processStartTicks !== null ||
      session.forwardPid !== null ||
      session.forwardStartTicks !== null ||
      session.startedAt !== p.startedAt ||
      session.parked !== false ||
      session.released !== false ||
      session.parkIncomplete !== true ||
      session.agentWorker !== undefined ||
      session.apiFoundation !== undefined
    )
      throw bad('absent base must be the exact scoped stub');
  }
  return p;
}

/**
 * Tri-state session read: `missing` is ENOENT only; anything else that cannot
 * be read or validated is `unreadable` (I/O) or `corrupt` (content).
 *
 * @param {string} sessionRoot
 * @param {string} slotId
 * @returns {{ state: 'missing' } | { state: 'present', session: Record<string, any>, pending: boolean, rawText: string } | { state: 'unreadable' | 'corrupt', reason: string }}
 */
export function readEnvironmentSessionState(sessionRoot, slotId) {
  const file = environmentSessionPath(sessionRoot, slotId);
  let bytes;
  try {
    bytes = readFileSync(file);
  } catch (error) {
    if (/** @type {{ code?: unknown }} */ (error)?.code === 'ENOENT')
      return { state: 'missing' };
    return { state: 'unreadable', reason: 'session-unreadable' };
  }
  let text;
  try {
    // Invalid UTF-8 is corrupt, never silently replaced.
    text = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    return { state: 'corrupt', reason: 'session-corrupt' };
  }
  try {
    const data = JSON.parse(text);
    if (!isPlainObject(data) || data.slotId !== slotId)
      return { state: 'corrupt', reason: 'session-corrupt' };
    validateSessionAgentWorker(data.agentWorker, slotId);
    validateSessionApiFoundation(data.apiFoundation, slotId);
    const pending = hasPendingSpawn(data);
    if (pending) validatePendingSpawn(data);
    validateD08SessionFixture(data);
    return { state: 'present', session: data, pending, rawText: text };
  } catch {
    return { state: 'corrupt', reason: 'session-corrupt' };
  }
}

/**
 * @param {string} sessionRoot
 * @param {string} slotId
 */
export function readEnvironmentSession(sessionRoot, slotId) {
  const read = readEnvironmentSessionState(sessionRoot, slotId);
  if (read.state === 'missing') return null;
  if (read.state === 'present') return read.session;
  throw refusal(
    'corrupt-session',
    `Session for ${slotId} is ${read.state === 'unreadable' ? 'unreadable' : 'corrupt'}.`,
  );
}

/**
 * @param {string} sessionRoot
 * @param {Record<string, unknown>} session
 */
export function writeEnvironmentSession(sessionRoot, session) {
  const slotId = String(session.slotId);
  validateSessionAgentWorker(session.agentWorker, slotId);
  validateSessionApiFoundation(session.apiFoundation, slotId);
  if (hasPendingSpawn(session))
    validatePendingSpawn(/** @type {Record<string, any>} */ (session));
  validateD08SessionFixture(session);
  const file = environmentSessionPath(sessionRoot, slotId);
  writeDevSessionJsonAtomically(file, session);
}

/**
 * Write one session record under the caller's slot lock and read it back.
 * Refuses (no write) when the file is unreadable/corrupt or already carries a
 * pending intent that the caller does not own (`replacePendingAttemptId`
 * must equal the existing attemptId). Success means the complete matching
 * JSON was observed, not power-loss durability.
 *
 * @param {string} sessionRoot
 * @param {Record<string, unknown>} session
 * Optional `expectedPrior` (`{state:'missing'}` or `{state:'present',rawText}`)
 * with the held `slotLock` makes the write an exact-prior compare-and-swap
 * under the cooperative owner lock: the fresh read must match the captured
 * bytes (or absence) or nothing is written. Not a filesystem CAS against a
 * noncooperating process.
 *
 * @param {{ replacePendingAttemptId?: string | null, expectedPrior?: { state: 'missing' } | { state: 'present', rawText: string }, slotLock?: { slotId: string, isHeld: () => boolean } }} [options]
 * @returns {{ ok: true, snapshot: Record<string, any> } | { ok: false, reason: string }}
 */
export function writeEnvironmentSessionVerified(
  sessionRoot,
  session,
  options = {},
) {
  const slotId = String(session.slotId);
  const current = readEnvironmentSessionState(sessionRoot, slotId);
  if (current.state === 'unreadable' || current.state === 'corrupt')
    return { ok: false, reason: current.reason };
  if (options.expectedPrior !== undefined) {
    const prior = options.expectedPrior;
    const lock = options.slotLock;
    if (
      !lock ||
      lock.slotId !== slotId ||
      typeof lock.isHeld !== 'function' ||
      lock.isHeld() !== true
    )
      return { ok: false, reason: 'slot-lock-not-held' };
    const matches =
      prior?.state === 'missing'
        ? current.state === 'missing'
        : prior?.state === 'present' &&
          typeof prior.rawText === 'string' &&
          current.state === 'present' &&
          current.rawText === prior.rawText;
    if (!matches) return { ok: false, reason: 'prior-mismatch' };
  }
  if (
    current.state === 'present' &&
    current.pending &&
    (!options.replacePendingAttemptId ||
      current.session.pendingSpawn.attemptId !==
        options.replacePendingAttemptId)
  )
    return { ok: false, reason: 'pending-spawn' };
  // Unresolved fixture metadata is never dropped or re-identified by a write.
  if (current.state === 'present') {
    const held = /** @type {any} */ (current.session.d08Fixture);
    const next = /** @type {any} */ (session.d08Fixture);
    if (
      held &&
      held.phase !== 'disabled' &&
      (!next || next.launchId !== held.launchId)
    )
      return { ok: false, reason: 'd08-fixture-dropped' };
  }
  try {
    writeEnvironmentSession(sessionRoot, session);
  } catch {
    return { ok: false, reason: 'write-failed' };
  }
  const back = readEnvironmentSessionState(sessionRoot, slotId);
  if (
    back.state !== 'present' ||
    JSON.stringify(back.session) !== JSON.stringify(session)
  )
    return { ok: false, reason: 'readback-mismatch' };
  return { ok: true, snapshot: back };
}

/**
 * @param {string} worktree
 */
export function readLegacyDevSession(worktree) {
  const file = join(resolve(worktree), '.offscreen', 'dev-session.json');
  if (!existsSync(file)) return null;
  try {
    const data = JSON.parse(readFileSync(file, 'utf8'));
    if (!data || typeof data !== 'object') {
      throw refusal('corrupt-session', 'Legacy dev session is corrupt.');
    }
    return data;
  } catch (error) {
    if (isAllocatorRefusal(error)) throw error;
    throw refusal('corrupt-session', 'Legacy dev session is unreadable.');
  }
}

/**
 * Shared read-only ownership authority for a v2 selected slot. Pure except
 * process reads; it never signals and never treats absence as proof.
 *
 * @param {{
 *   owner: Record<string, any> | null | undefined,
 *   session: Record<string, any> | null | undefined,
 *   processDeps?: { pidAlive?: (pid: number) => boolean | null, readStartTicks?: (pid: number) => string | null },
 *   checkout?: string | null,
 *   requireIncarnation?: boolean,
 * }} input
 * @returns {{
 *   state: 'absent' | 'active' | 'inactive' | 'parked' | 'conflict' | 'unknown',
 *   reason: string,
 *   tilt: ReturnType<typeof observeProcessIncarnation>,
 *   forward: ReturnType<typeof observeProcessIncarnation>,
 *   incarnation: null | { slotId: string, namespace: string, checkoutPath: string, gamePort: number, tiltPort: number, pid: number, processStartTicks: string, startedAt: string },
 *   processesStopped: boolean,
 * }}
 */
export function observeV2SessionOwnership(input) {
  const { owner, session } = input;
  const deps = input.processDeps ?? {};
  const noProc = observeProcessIncarnation(null, deps);
  const done = (state, reason, extra = {}) => ({
    state,
    reason,
    tilt: noProc,
    forward: noProc,
    incarnation: null,
    processesStopped: false,
    ...extra,
  });
  const conflict = (reason, extra) => done('conflict', reason, extra);
  // Owner gate: attached, kind cluster, canonical namespace, strict ports.
  if (!isPlainObject(owner)) return conflict('owner-malformed');
  if (
    typeof owner.slotId !== 'string' ||
    typeof owner.worktreePath !== 'string' ||
    !isAbsolute(owner.worktreePath)
  )
    return conflict('owner-unattached');
  if (owner.cluster !== DEV_CLUSTER_NAME) return conflict('cluster-mismatch');
  if (owner.namespace !== deriveDevNamespace(owner.slotId))
    return conflict('namespace-noncanonical');
  if (
    !Number.isInteger(owner.ports?.game) ||
    !Number.isInteger(owner.ports?.tilt)
  )
    return conflict('owner-ports-invalid');
  if (
    input.checkout !== undefined &&
    input.checkout !== null &&
    resolve(input.checkout) !== owner.worktreePath
  )
    return conflict('checkout-mismatch');
  const identityOf = (value) => {
    if (value === null || value === undefined) return { ok: true, value: null };
    if (
      !isPlainObject(value) ||
      !Number.isInteger(value.pid) ||
      value.pid <= 0 ||
      !(
        (typeof value.startTimeJiffies === 'string' &&
          CANONICAL_TICKS.test(value.startTimeJiffies)) ||
        (Number.isSafeInteger(value.startTimeJiffies) &&
          value.startTimeJiffies >= 0)
      )
    )
      return { ok: false, value: null };
    return {
      ok: true,
      value: { pid: value.pid, ticks: String(value.startTimeJiffies) },
    };
  };
  const lease = identityOf(owner.lease);
  const registered = identityOf(owner.processIdentity);
  if (!lease.ok || !registered.ok) return conflict('legacy-identity-malformed');
  if (session === null || session === undefined) {
    return lease.value === null && registered.value === null
      ? done('absent', 'no-session')
      : conflict('legacy-identity-without-session');
  }
  if (!isPlainObject(session)) return done('unknown', 'session-malformed');
  if (hasPendingSpawn(session)) {
    try {
      validatePendingSpawn(session, owner);
    } catch {
      return done('unknown', 'corrupt-pending-spawn');
    }
    return done('unknown', 'pending-spawn');
  }
  if (
    session.slotId !== owner.slotId ||
    session.namespace !== owner.namespace ||
    typeof session.checkoutPath !== 'string' ||
    session.checkoutPath !== owner.worktreePath ||
    session.gamePort !== owner.ports.game ||
    session.tiltPort !== owner.ports.tilt ||
    (session.cluster !== undefined && session.cluster !== DEV_CLUSTER_NAME)
  )
    return conflict('session-scope-mismatch');
  for (const flag of ['parked', 'released', 'stopped', 'parkIncomplete']) {
    if (session[flag] !== undefined && typeof session[flag] !== 'boolean')
      return conflict('session-flags-invalid');
  }
  for (const claimed of [lease.value, registered.value]) {
    if (
      claimed &&
      (claimed.pid !== session.pid ||
        claimed.ticks !== session.processStartTicks)
    )
      return conflict('legacy-identity-mismatch');
  }
  const tilt = observeProcessIncarnation(
    { pid: session.pid, processStartTicks: session.processStartTicks },
    deps,
  );
  const forward = observeProcessIncarnation(
    { pid: session.forwardPid, processStartTicks: session.forwardStartTicks },
    deps,
  );
  const incarnation =
    tilt.state !== 'absent' &&
    tilt.state !== 'unknown' &&
    typeof session.startedAt === 'string' &&
    session.startedAt !== ''
      ? {
          slotId: session.slotId,
          namespace: session.namespace,
          checkoutPath: session.checkoutPath,
          gamePort: session.gamePort,
          tiltPort: session.tiltPort,
          pid: /** @type {number} */ (tilt.pid),
          processStartTicks: /** @type {string} */ (tilt.processStartTicks),
          startedAt: session.startedAt,
        }
      : null;
  const out = (state, reason, processesStopped = false) => ({
    state,
    reason,
    tilt,
    forward,
    incarnation,
    processesStopped,
  });
  const gone = (o) => o.state === 'absent' || o.state === 'gone';
  if (tilt.state === 'unknown' || forward.state === 'unknown')
    return out('unknown', 'process-unknown');
  const claimsPark = session.parked === true || session.released === true;
  if (claimsPark && session.parkIncomplete !== true) {
    if (
      session.parked !== true ||
      session.released !== true ||
      session.stopped !== true
    )
      return out('conflict', 'park-flags-inconsistent');
    if (tilt.state === 'owned' || forward.state === 'owned')
      return out('conflict', 'parked-process-live');
    // A reused historical PID only proves the old incarnation is gone.
    return out('parked', 'parked', true);
  }
  if (session.parkIncomplete === true) {
    return tilt.state === 'owned' || forward.state === 'owned' || claimsPark
      ? out('conflict', 'park-incomplete')
      : tilt.state === 'reused' || forward.state === 'reused'
        ? out('conflict', 'process-reused')
        : out('inactive', 'park-incomplete');
  }
  if (tilt.state === 'absent') return out('conflict', 'tilt-missing');
  if (tilt.state === 'reused' || forward.state === 'reused')
    return out('conflict', 'process-reused');
  if (tilt.state === 'owned') {
    if (session.stopped === true)
      return out('conflict', 'stopped-process-live');
    if (!incarnation && input.requireIncarnation !== false)
      return out('conflict', 'startedAt-invalid');
    return out('active', 'active');
  }
  // Tilt is positively gone.
  return forward.state === 'owned'
    ? out('inactive', 'forward-cleanup-required')
    : out('inactive', 'tilt-gone', gone(forward));
}

/**
 * Adopt one legacy checkout session into the slot-keyed store.
 * The original file is left in place.
 *
 * @param {{
 *   worktree: string,
 *   owner: { slotId: string, worktreePath: string, namespace: string, ports: { game: number, tilt: number } },
 *   sessionRoot: string,
 *   assess?: typeof assessOwnedProcess,
 * }} input
 */
export function adoptLegacyEnvironmentSession(input) {
  const legacy = readLegacyDevSession(input.owner.worktreePath);
  if (!legacy)
    throw refusal(
      'legacy-session-missing',
      `No legacy session for ${input.owner.slotId}.`,
    );
  const checkout = resolve(input.owner.worktreePath);
  if (resolve(input.worktree) !== checkout) {
    throw refusal(
      'checkout-mismatch',
      'Legacy session checkout does not match the selected source.',
    );
  }
  if (legacy.slotId !== input.owner.slotId) {
    throw refusal(
      'slot-mismatch',
      `Legacy session ${legacy.slotId} is not ${input.owner.slotId}.`,
    );
  }
  if (legacy.namespace !== input.owner.namespace) {
    throw refusal(
      'namespace-mismatch',
      `Legacy namespace ${legacy.namespace} is not ${input.owner.namespace}.`,
    );
  }
  if (
    legacy.gamePort !== input.owner.ports.game ||
    legacy.tiltPort !== input.owner.ports.tilt
  ) {
    throw refusal(
      'port-mismatch',
      `Legacy ports do not match ${input.owner.slotId}.`,
    );
  }
  const assess = input.assess ?? assessOwnedProcess;
  const tilt = assess(legacy, input.processDeps);
  const forward = assess(
    {
      pid: legacy.forwardPid,
      processStartTicks: legacy.forwardStartTicks,
    },
    input.processDeps,
  );
  if (!tilt.owned || !forward.owned) {
    throw refusal(
      'process-ownership-unverified',
      `Legacy ${input.owner.slotId} process ownership is ${tilt.reason}/${forward.reason}.`,
    );
  }
  const existing = readEnvironmentSessionState(
    input.sessionRoot,
    input.owner.slotId,
  );
  if (existing.state === 'unreadable' || existing.state === 'corrupt') {
    throw refusal(
      'session-state-unverified',
      `Existing session for ${input.owner.slotId} cannot be verified; adoption refused.`,
    );
  }
  if (existing.state === 'present' && existing.pending) {
    throw refusal(
      'pending-spawn',
      `Session for ${input.owner.slotId} has a pending spawn; adoption refused.`,
    );
  }
  const adopted = {
    ...legacy,
    checkoutPath: checkout,
    adoptedFrom: join(checkout, '.offscreen', 'dev-session.json'),
  };
  writeEnvironmentSession(input.sessionRoot, adopted);
  const receiptDir = join(input.sessionRoot, 'receipts');
  mkdirSync(receiptDir, { recursive: true });
  writeFileSync(
    join(receiptDir, `${input.owner.slotId}.json`),
    `${JSON.stringify({
      slotId: input.owner.slotId,
      legacyPath: adopted.adoptedFrom,
      preserved: true,
    })}\n`,
  );
  return adopted;
}

/**
 * Stop one environment only after its session matches the registry record
 * and the live PID start time matches. A failed check does not signal,
 * scale, or delete session state.
 *
 * @param {{
 *   owner: { slotId: string, worktreePath: string, namespace: string, ports: { game: number, tilt: number } },
 *   sessionRoot: string,
 *   session?: Record<string, unknown> | null,
 *   signal?: (pid: number, signal: string) => void,
 *   scale?: (namespace: string) => void,
 *   processDeps: { pidAlive: (pid: number) => boolean, readStartTicks: (pid: number) => string | null },
 * }} input
 */
export function stopSelectedEnvironment(input) {
  const session =
    input.session ??
    readEnvironmentSession(input.sessionRoot, input.owner.slotId);
  if (!session) {
    return {
      ok: true,
      idempotent: true,
      signalled: false,
      scaled: false,
      reason: 'already_stopped',
    };
  }
  if (hasPendingSpawn(session)) {
    return {
      ok: false,
      signalled: false,
      scaled: false,
      reason: 'pending_spawn',
    };
  }
  if (
    session.slotId !== input.owner.slotId ||
    session.namespace !== input.owner.namespace
  ) {
    return {
      ok: false,
      signalled: false,
      scaled: false,
      reason: 'slot_or_namespace_mismatch',
    };
  }
  if (
    resolve(String(session.checkoutPath ?? input.owner.worktreePath)) !==
    resolve(input.owner.worktreePath)
  ) {
    return {
      ok: false,
      signalled: false,
      scaled: false,
      reason: 'checkout_mismatch',
    };
  }
  if (
    session.gamePort !== input.owner.ports.game ||
    session.tiltPort !== input.owner.ports.tilt
  ) {
    return {
      ok: false,
      signalled: false,
      scaled: false,
      reason: 'port_mismatch',
    };
  }
  const assess = assessOwnedProcess(session, input.processDeps);
  if (!assess.owned) {
    if (assess.reason === 'not_running' || assess.reason === 'missing_pid') {
      return {
        ok: true,
        idempotent: true,
        signalled: false,
        scaled: false,
        reason: 'already_stopped',
      };
    }
    return {
      ok: false,
      signalled: false,
      scaled: false,
      reason: assess.reason,
    };
  }
  const signal = input.signal ?? (() => {});
  signal(Number(session.pid), 'SIGTERM');
  const forward = assessOwnedProcess(
    {
      pid: session.forwardPid,
      processStartTicks: session.forwardStartTicks,
    },
    input.processDeps,
  );
  if (forward.owned) signal(Number(session.forwardPid), 'SIGTERM');
  if (input.scale) input.scale(input.owner.namespace);
  writeEnvironmentSession(input.sessionRoot, {
    ...session,
    stopped: true,
    stoppedAt: new Date().toISOString(),
  });
  return {
    ok: true,
    idempotent: false,
    signalled: true,
    scaled: Boolean(input.scale),
    reason: 'owned',
  };
}

export const PARKED_APPLICATION_ROLES = Object.freeze([
  'game-web',
  'game-api',
  'game-authority',
  'game-control',
  'game-executor',
  'game-relay',
]);

function reservationMatchesSession(owner, session) {
  if (!owner.lease) return true;
  return (
    owner.lease.pid === Number(session.pid) &&
    String(owner.lease.startTimeJiffies) === String(session.processStartTicks)
  );
}

/** The one optional Deployment (WR-E1-05); never a member of the fixed six. */
export const OPTIONAL_AGENT_ROLE = 'agent-worker';

/** The optional API-foundation Deployment (API-E1-14); not the legacy `game-api`. */
export const OPTIONAL_API_ROLE = 'api-foundation';

/**
 * Roles whose desired replicas are not the expected zero. The expected set is
 * the original six plus the optional role exactly when the selected current
 * durable record knows its Deployment UID. An optional resource that is
 * present without a known record is unexpected, and a known one that is
 * missing is lost; both are reported so no caller can release.
 *
 * @param {Record<string, number> | null | undefined} desired
 * @param {{ deploymentUid?: string | null } | null | undefined} agentRecord
 * @returns {string[]}
 */
export function desiredLeftoverRoles(
  desired,
  agentRecord = null,
  apiRecord = undefined,
) {
  const leftover = PARKED_APPLICATION_ROLES.filter(
    (role) => desired?.[role] !== 0,
  );
  const present = Object.hasOwn(desired ?? {}, OPTIONAL_AGENT_ROLE);
  if (!agentRecord) {
    if (present) leftover.push(OPTIONAL_AGENT_ROLE);
  } else if (
    agentRecord.deploymentUid === null ||
    !present ||
    desired[OPTIONAL_AGENT_ROLE] !== 0
  ) {
    leftover.push(OPTIONAL_AGENT_ROLE);
  }
  // The API role (API-E1-14) is considered only when the caller supplies the
  // selected durable record view: undefined keeps the prior behavior exactly,
  // null means "no record" (a present resource is unexpected), a record must
  // have an acknowledged UID and read back as exactly zero. Unknown (missing
  // or non-numeric) never counts as zero.
  if (apiRecord !== undefined) {
    const apiPresent = Object.hasOwn(desired ?? {}, OPTIONAL_API_ROLE);
    if (!apiRecord) {
      if (apiPresent) leftover.push(OPTIONAL_API_ROLE);
    } else if (
      apiRecord.deploymentUid === null ||
      !apiPresent ||
      desired[OPTIONAL_API_ROLE] !== 0
    ) {
      leftover.push(OPTIONAL_API_ROLE);
    }
  }
  return leftover;
}

/** Alias so park can shadow the writer without a temporal-dead-zone read. */
function rawWriteEnvironmentSession(root, record) {
  return writeEnvironmentSession(root, record);
}

function desiredAreZero(desired, agentRecord = null, apiRecord = undefined) {
  return desiredLeftoverRoles(desired, agentRecord, apiRecord).length === 0;
}

/**
 * Park one owned environment: stop its fenced processes, scale its six
 * application Deployments to zero, and clear the active reservation only
 * after desired replicas read back as zero. Tenants, namespace, ports and
 * image artifacts stay. A failed check or partial scale keeps the session.
 *
 * @param {{
 *   owner: { slotId: string, worktreePath: string, namespace: string, ports: { game: number, tilt: number }, lease?: { pid: number, startTimeJiffies: number } | null, resourceUids?: Record<string, string> },
 *   sessionRoot: string,
 *   session?: Record<string, unknown> | null,
 *   signal?: (pid: number, signal: string) => void,
 *   scaleRole?: (namespace: string, role: string) => void,
 *   readDesiredReplicas?: (namespace: string) => Record<string, number>,
 *   clearReservation?: (owner: object) => void,
 *   agentWorkerRecord?: object | null,
 *   agentWorkerReadError?: string | null,
 *   parkAgentWorker?: (record: object) => { ok: boolean, reason?: string },
 *   apiFoundationRecord?: object | null,
 *   apiFoundationReadError?: string | null,
 *   parkApiFoundation?: (record: object) => { ok: boolean, reason?: string, laneReleased?: boolean, laneFrozen?: boolean, continuity?: object | null },
 *   observeOwnership?: typeof observeV2SessionOwnership,
 *   activeConsumer?: string | null,
 *   processDeps: { pidAlive: (pid: number) => boolean, readStartTicks: (pid: number) => string | null },
 * }} input
 */
export function parkSelectedEnvironment(input) {
  const session =
    input.session ??
    readEnvironmentSession(input.sessionRoot, input.owner.slotId);
  // Any incomplete park write on a D08 record also marks the fixture phase
  // park-incomplete (never promoted to disabled without barrier proof).
  const incompleteMapped = (record) =>
    record?.parkIncomplete === true &&
    record.d08Fixture &&
    record.d08Fixture.phase !== 'disabled'
      ? {
          ...record,
          d08Fixture: { ...record.d08Fixture, phase: 'park-incomplete' },
        }
      : record;
  // Exact-prior custody (v2 callers holding the slot lock): every failure and
  // controlled transition is a verified CAS against the captured prior bytes,
  // after a fresh guard. Authority ambiguity writes nothing and stops effects.
  const slotLock = input.slotLock ?? null;
  const custodyMode = slotLock !== null;
  /** @type {{ state: 'missing' } | { state: 'present', rawText: string } | null} */
  let expectedPrior = null;
  let custodyBroken = null;
  let ownerReleased = false;
  if (custodyMode) {
    const first = readEnvironmentSessionState(
      input.sessionRoot,
      input.owner.slotId,
    );
    if (first.state === 'present')
      expectedPrior = { state: 'present', rawText: first.rawText };
    else if (first.state === 'missing') expectedPrior = { state: 'missing' };
    else custodyBroken = 'custody_session_unreadable';
    if (
      !custodyBroken &&
      input.session &&
      (first.state !== 'present' ||
        JSON.stringify(first.session) !== JSON.stringify(input.session))
    )
      custodyBroken = 'custody_session_changed';
  }
  const custodyGuard = () => {
    if (!custodyMode) return { ok: true };
    if (custodyBroken) return { ok: false, reason: custodyBroken };
    if (
      slotLock.slotId !== input.owner.slotId ||
      typeof slotLock.isHeld !== 'function' ||
      slotLock.isHeld() !== true
    )
      return { ok: false, reason: 'custody_lock_lost' };
    const fresh = readEnvironmentSessionState(
      input.sessionRoot,
      input.owner.slotId,
    );
    const same =
      expectedPrior?.state === 'missing'
        ? fresh.state === 'missing'
        : fresh.state === 'present' && fresh.rawText === expectedPrior?.rawText;
    if (!same) return { ok: false, reason: 'custody_session_changed' };
    if (typeof input.d08Custody === 'function') {
      let r;
      try {
        r = input.d08Custody({
          expectedPrior,
          expectedOwner: input.owner,
          released: ownerReleased,
        });
      } catch {
        r = null;
      }
      if (r?.ok !== true)
        return { ok: false, reason: r?.reason ?? 'custody_owner_changed' };
    }
    return { ok: true };
  };
  /** Refresh custody before an effect; a loss is a static refusal. */
  const custodyLost = () => {
    const g = custodyGuard();
    if (g.ok) return null;
    custodyBroken = custodyBroken ?? g.reason;
    return {
      ok: false,
      released: false,
      signalled: false,
      scaled: false,
      reason: g.reason,
      tenantIdentity: {
        namespace: input.owner.namespace,
        resourceUids: input.owner.resourceUids ?? null,
        ports: input.owner.ports,
      },
    };
  };
  /** Verified write: legacy raw write without a lock, exact-prior CAS with one. */
  const persist = (record, verified = false) => {
    const mapped = incompleteMapped(record);
    if (!custodyMode) {
      if (verified) return writeEnvironmentSessionVerified(input.sessionRoot, mapped);
      rawWriteEnvironmentSession(input.sessionRoot, mapped);
      return { ok: true };
    }
    if (!custodyGuard().ok) {
      custodyBroken = custodyBroken ?? 'custody_lost';
      return { ok: false, reason: 'custody_lost' };
    }
    const w = writeEnvironmentSessionVerified(input.sessionRoot, mapped, {
      expectedPrior: /** @type {any} */ (expectedPrior),
      slotLock,
    });
    if (w.ok)
      expectedPrior = { state: 'present', rawText: w.snapshot.rawText };
    else custodyBroken = custodyBroken ?? w.reason;
    return w;
  };
  const writeEnvironmentSession = (_root, record) => {
    persist(record);
  };
  const d08Held = session?.d08Fixture !== undefined;
  const barrierFn =
    typeof input.d08Barrier === 'function' ? input.d08Barrier : null;
  /** Positive S2 barrier: exactly ok with a disabled/absent state. */
  const runD08Barrier = () => {
    if (!barrierFn) return { ok: false, reason: 'd08-barrier-missing' };
    const before = custodyGuard();
    if (!before.ok) return { ok: false, reason: before.reason, custodyLost: true };
    try {
      const r = barrierFn({ owner: input.owner, session });
      const after = custodyGuard();
      if (!after.ok) return { ok: false, reason: after.reason, custodyLost: true };
      return r?.ok === true && (r.state === 'disabled' || r.state === 'absent')
        ? r
        : { ok: false, reason: r?.reason ?? 'd08-barrier-failed', partial: r?.partial };
    } catch {
      return { ok: false, reason: 'd08-barrier-fault' };
    }
  };
  /** Barrier refusal: keep lease/record/handoff, persist park-incomplete via a verified write. */
  const d08BarrierFailure = (fenced, scaledNow, extra = {}) => {
    let persisted = false;
    try {
      if (fenced.custodyLost) throw new Error('custody-lost');
      persisted =
        persist({
          ...session,
          ...extra,
          parkIncomplete: true,
          released: false,
          parked: false,
          ...(d08Held && session.d08Fixture.phase !== 'disabled'
            ? { d08Fixture: { ...session.d08Fixture, phase: 'park-incomplete' } }
            : {}),
        }, true).ok === true;
    } catch {
      persisted = false;
    }
    return {
      ok: false,
      released: false,
      signalled: false,
      scaled: scaledNow,
      reason: `d08_barrier:${fenced.reason}`,
      tenantIdentity: {
        namespace: input.owner.namespace,
        resourceUids: input.owner.resourceUids ?? null,
        ports: input.owner.ports,
      },
      incompletePersisted: persisted,
      ...(fenced.partial ? { partial: fenced.partial } : {}),
    };
  };
  const readDesired =
    input.readDesiredReplicas ??
    (() =>
      Object.fromEntries(PARKED_APPLICATION_ROLES.map((role) => [role, 0])));
  const tenantIdentity = {
    namespace: input.owner.namespace,
    resourceUids: input.owner.resourceUids ?? null,
    ports: input.owner.ports,
  };
  // The selected current durable record (read by the caller under the slot
  // lock) is the only source of optional-role expectations; never the session
  // or an ambient flag. undefined/null means no optional role is known.
  const agentRecord = input.agentWorkerRecord ?? null;
  // API-foundation record view (undefined = no API selection or knowledge:
  // behavior is then identical to the Worker-only park).
  const apiRecord = input.apiFoundationRecord;
  const apiPresent = apiRecord !== undefined && apiRecord !== null;
  const agentGate = (reason) => ({
    ok: false,
    released: false,
    signalled: false,
    scaled: false,
    reason,
    tenantIdentity,
  });
  {
    const lostAtEntry = custodyLost();
    if (lostAtEntry) return lostAtEntry;
  }
  if (hasPendingSpawn(session)) {
    // A pending spawn is custody of an unresolved child: no signal, scale,
    // write or idempotent success is allowed from the park route.
    return agentGate('pending_spawn');
  }
  // D08 metadata without the production barrier is never parked or released.
  if (d08Held && !barrierFn) return agentGate('d08_barrier_missing');
  if (input.agentWorkerReadError) {
    return agentGate('agent_worker_record_unreadable');
  }
  if (input.apiFoundationReadError) {
    return agentGate('api_foundation_record_unreadable');
  }
  if (apiPresent) {
    try {
      validateApiFoundationRecord(apiRecord);
    } catch {
      return agentGate('api_foundation_record_invalid');
    }
    // DER01 ownership first: a pendingSpawn, unknown or conflicting session is
    // a refusal before any signal, scale, write or idempotent return. The
    // durable pending marker is never cleared from this route.
    if (session) {
      const observed = (input.observeOwnership ?? observeV2SessionOwnership)({
        owner: input.owner,
        session,
        processDeps: input.processDeps,
        checkout: input.owner.worktreePath,
      });
      if (observed.state === 'unknown' || observed.state === 'conflict') {
        return agentGate(`api_foundation_session_${observed.state}`);
      }
    }
  }
  if (agentRecord) {
    try {
      validateAgentWorkerRecord(agentRecord);
    } catch {
      return agentGate('agent_worker_record_invalid');
    }
  }
  // Read-only layout preflight before any signal, scale or write (v2 callers).
  if (typeof input.d08Preflight === 'function' && session) {
    let pre;
    try {
      pre = input.d08Preflight({ owner: input.owner, session });
    } catch {
      pre = null;
    }
    const lostPre = custodyLost();
    if (lostPre) return lostPre;
    if (pre?.ok !== true)
      return agentGate(`d08_preflight:${pre?.reason ?? 'refused'}`);
  }
  const runAgentPark = () => {
    if (typeof input.parkAgentWorker !== 'function') {
      return { ok: false, reason: 'agent_worker_park_unavailable' };
    }
    try {
      const outcome = input.parkAgentWorker(agentRecord);
      return outcome?.ok === true
        ? { ok: true }
        : { ok: false, reason: outcome?.reason ?? 'agent_worker_park_failed' };
    } catch {
      return { ok: false, reason: 'agent_worker_park_failed' };
    }
  };
  const runApiPark = () => {
    if (typeof input.parkApiFoundation !== 'function') {
      return { ok: false, reason: 'api_foundation_park_unavailable' };
    }
    try {
      const outcome = input.parkApiFoundation(apiRecord);
      return {
        ok: outcome?.ok === true,
        reason:
          outcome?.ok === true
            ? undefined
            : (outcome?.reason ?? 'api_foundation_park_failed'),
        // Lane custody is reported next to, never instead of, the park outcome.
        laneReleased: false,
        laneFrozen: outcome?.laneFrozen !== false,
        continuity: outcome?.continuity ?? null,
      };
    } catch {
      return {
        ok: false,
        reason: 'api_foundation_park_failed',
        laneReleased: false,
        laneFrozen: true,
        continuity: null,
      };
    }
  };
  const apiReport = (outcome) =>
    apiPresent && outcome
      ? {
          apiFoundation: {
            laneReleased: false,
            laneFrozen: outcome.laneFrozen,
            continuity: outcome.continuity,
          },
        }
      : {};
  if (!session) {
    return {
      ok: false,
      released: false,
      signalled: false,
      scaled: false,
      reason: 'missing_session',
      tenantIdentity,
    };
  }
  if (
    session.slotId !== input.owner.slotId ||
    session.namespace !== input.owner.namespace
  ) {
    return {
      ok: false,
      released: false,
      signalled: false,
      scaled: false,
      reason: 'slot_or_namespace_mismatch',
      tenantIdentity,
    };
  }
  if (
    resolve(String(session.checkoutPath ?? '')) !==
    resolve(input.owner.worktreePath)
  ) {
    return {
      ok: false,
      released: false,
      signalled: false,
      scaled: false,
      reason: 'checkout_mismatch',
      tenantIdentity,
    };
  }
  if (
    input.activeConsumer &&
    session.consumerId &&
    input.activeConsumer !== session.consumerId
  ) {
    return {
      ok: false,
      released: false,
      signalled: false,
      scaled: false,
      reason: 'foreign_consumer',
      tenantIdentity,
    };
  }
  if (!reservationMatchesSession(input.owner, session)) {
    return {
      ok: false,
      released: false,
      signalled: false,
      scaled: false,
      reason: 'foreign_lease',
      tenantIdentity,
    };
  }
  // Only a strict `false` from the probe is a positive free-port observation.
  // A missing probe, a throw, `'unknown'` or anything else is unverified and
  // never releases, including the already-parked idempotent path.
  const observePorts = () => {
    if (typeof input.portOccupied !== 'function') return 'unknown';
    try {
      const seen = input.portOccupied(input.owner.ports);
      return seen === false ? 'free' : seen === true ? 'occupied' : 'unknown';
    } catch {
      return 'unknown';
    }
  };
  if (session?.parked === true) {
    const seen = observePorts();
    if (seen !== 'free') {
      return {
        ok: false,
        released: false,
        signalled: false,
        scaled: false,
        reason:
          seen === 'occupied' ? 'conflicting_listener' : 'port_unverified',
        tenantIdentity,
      };
    }
  }
  // Both original incarnations are observed before any idempotent return.
  const parkedClaim = session.parked === true;
  const observeRecord = (record) =>
    observeProcessIncarnation(record, input.processDeps);
  const tiltSeen = observeRecord({
    pid: session.pid,
    processStartTicks: session.processStartTicks,
  });
  const forwardSeen = observeRecord({
    pid: session.forwardPid,
    processStartTicks: session.forwardStartTicks,
  });
  // A reused PID in an already parked record only proves the old incarnation
  // is gone; before parking it fails closed under the existing policy.
  const settled = (seen) =>
    seen.state === 'gone' ||
    seen.state === 'absent' ||
    (parkedClaim && seen.state === 'reused');
  for (const seen of [tiltSeen, forwardSeen]) {
    if (seen.state !== 'owned' && !settled(seen)) {
      // A missing recorded PID pair half (for example PID without ticks) is
      // reported as the legacy reason; unobservable processes are unknown.
      if (seen === forwardSeen && session.forwardPid == null) continue;
      return {
        ok: false,
        released: false,
        signalled: false,
        scaled: false,
        reason: seen.reason,
        tenantIdentity,
      };
    }
  }
  const tiltOwned = tiltSeen.state === 'owned';
  const forwardOwned = forwardSeen.state === 'owned';
  if (
    session?.parked === true &&
    !tiltOwned &&
    !forwardOwned &&
    !input.owner.lease &&
    !(d08Held && session.d08Fixture.phase !== 'disabled') &&
    desiredAreZero(
      readDesired(input.owner.namespace),
      agentRecord,
      apiPresent ? apiRecord : undefined,
    )
  ) {
    // S2 barrier before the already-parked early success (even at zero).
    if (barrierFn) {
      const fenced = runD08Barrier();
      if (!fenced.ok) return d08BarrierFailure(fenced, false);
    }
    // Same evidence again: every known retained role must still verify (API
    // first, then the Worker); a retained unselected API at zero verifies and
    // is never removed.
    let apiSeen = null;
    if (apiPresent) {
      apiSeen = runApiPark();
      if (!apiSeen.ok)
        return { ...agentGate(apiSeen.reason), ...apiReport(apiSeen) };
    }
    if (agentRecord) {
      const verified = runAgentPark();
      if (!verified.ok)
        return { ...agentGate(verified.reason), ...apiReport(apiSeen) };
    }
    return {
      ok: true,
      idempotent: true,
      released: true,
      signalled: false,
      scaled: false,
      reason: 'already_parked',
      tenantIdentity,
      ...apiReport(apiSeen),
    };
  }
  const signal = input.signal ?? (() => {});
  const stoppedProcess = (record) => {
    const seen = observeRecord(record);
    return (
      seen.state === 'gone' ||
      seen.state === 'absent' ||
      seen.state === 'reused'
    );
  };
  let signalled = false;
  const targets = [];
  if (tiltOwned)
    targets.push({
      pid: session.pid,
      processStartTicks: session.processStartTicks,
    });
  if (forwardOwned)
    targets.push({
      pid: session.forwardPid,
      processStartTicks: session.forwardStartTicks,
    });
  const failSignal = () => {
    writeEnvironmentSession(input.sessionRoot, {
      ...session,
      processesStopped: false,
      parkIncomplete: true,
      released: false,
      parked: false,
    });
    return {
      ok: false,
      released: false,
      signalled,
      scaled: false,
      reason: 'signal-failed',
      tenantIdentity,
    };
  };
  const markIncomplete = () => {
    // An unobservable process is an authority ambiguity under custody: no write.
    if (custodyMode) return;
    writeEnvironmentSession(input.sessionRoot, {
      ...session,
      processesStopped: false,
      parkIncomplete: true,
      released: false,
      parked: false,
    });
  };
  // Original PID and start ticks are verified immediately before every signal.
  // An unobservable process is never gone: incomplete record, no scale.
  const verifiedOrStopped = (target) => {
    const seen = observeRecord(target);
    if (seen.state === 'owned') return { owned: true };
    if (stoppedProcess(target)) return { owned: false };
    markIncomplete();
    return {
      owned: false,
      failure: {
        ok: false,
        released: false,
        signalled,
        scaled: false,
        reason: seen.reason,
        tenantIdentity,
      },
    };
  };
  // Tilt is recorded first. Its exit is confirmed before the forwarder is signalled.
  for (const target of targets) {
    const again = verifiedOrStopped(target);
    if (again.failure) return again.failure;
    if (!again.owned) continue;
    const beforeSignal = verifiedOrStopped(target);
    if (beforeSignal.failure) return beforeSignal.failure;
    if (!beforeSignal.owned) continue;
    const lostTerm = custodyLost();
    if (lostTerm) return { ...lostTerm, signalled };
    try {
      signal(Number(target.pid), 'SIGTERM');
    } catch {
      return failSignal();
    }
    signalled = true;
    // kubectl port-forward often exits after the first 250ms. Forty 50ms polls cover about two seconds.
    const waitForExit = (attempts) => {
      for (let attempt = 0; attempt < attempts; attempt += 1) {
        if (stoppedProcess(target)) return true;
        input.processDeps.sleep?.(attempt);
      }
      return stoppedProcess(target);
    };
    let gone = waitForExit(40);
    if (!gone) {
      // Re-check PID and start time. A reused PID must not receive SIGKILL.
      const stillOwned = verifiedOrStopped(target);
      if (stillOwned.failure) return stillOwned.failure;
      if (!stillOwned.owned) {
        gone = true;
      } else {
        const beforeKill = verifiedOrStopped(target);
        if (beforeKill.failure) return beforeKill.failure;
        const lostKill = beforeKill.owned ? custodyLost() : null;
        if (lostKill) return { ...lostKill, signalled };
        if (!beforeKill.owned) {
          gone = true;
        } else {
          // Under memory pressure Tilt can ignore SIGTERM for the whole polite wait.
          try {
            signal(Number(target.pid), 'SIGKILL');
          } catch {
            return failSignal();
          }
          gone = waitForExit(10);
        }
      }
    }
    if (!gone) {
      writeEnvironmentSession(input.sessionRoot, {
        ...session,
        processesStopped: false,
        parkIncomplete: true,
        released: false,
        parked: false,
      });
      return {
        ok: false,
        released: false,
        signalled,
        scaled: false,
        reason: 'process-stop-incomplete',
        tenantIdentity,
      };
    }
  }
  const portsSeen = observePorts();
  if (portsSeen !== 'free') {
    if (!(custodyMode && portsSeen !== 'occupied'))
      writeEnvironmentSession(input.sessionRoot, {
      ...session,
      processesStopped: true,
      parkIncomplete: true,
      released: false,
      parked: false,
    });
    return {
      ok: false,
      released: false,
      signalled,
      scaled: false,
      reason:
        portsSeen === 'occupied' ? 'conflicting_listener' : 'port_unverified',
      tenantIdentity,
    };
  }
  // A session selection that does not match the selected record is stale; the
  // writers are stopped, but nothing is mutated and nothing is released.
  const sessionAgent = session.agentWorker;
  if (
    sessionAgent !== undefined &&
    (!agentRecord || agentRecord.deploymentUid !== sessionAgent?.deploymentUid)
  ) {
    writeEnvironmentSession(input.sessionRoot, {
      ...session,
      processesStopped: signalled || session.processesStopped === true,
      parkIncomplete: true,
      released: false,
      parked: false,
    });
    return { ...agentGate('agent_worker_session_mismatch'), signalled };
  }
  // A session API selection must match the selected record; otherwise it is
  // stale: writers are stopped, nothing further is mutated or released.
  const sessionApi = session.apiFoundation;
  if (
    sessionApi !== undefined &&
    (!apiPresent || apiRecord.deploymentUid !== sessionApi?.deploymentUid)
  ) {
    writeEnvironmentSession(input.sessionRoot, {
      ...session,
      processesStopped: signalled || session.processesStopped === true,
      parkIncomplete: true,
      released: false,
      parked: false,
    });
    return { ...agentGate('api_foundation_session_mismatch'), signalled };
  }
  const scaleRole = input.scaleRole ?? (() => {});
  const scaled = [];
  try {
    for (const role of PARKED_APPLICATION_ROLES) {
      const lostScale = custodyLost();
      if (lostScale) return { ...lostScale, signalled, scaledRoles: scaled };
      scaleRole(input.owner.namespace, role);
      scaled.push(role);
    }
  } catch (error) {
    writeEnvironmentSession(input.sessionRoot, {
      ...session,
      processesStopped: signalled || session.processesStopped === true,
      parkIncomplete: true,
      released: false,
      scaledRoles: scaled,
      parkError: error instanceof Error ? error.message : String(error),
    });
    return {
      ok: false,
      released: false,
      signalled,
      scaled: false,
      reason: 'scale_incomplete',
      tenantIdentity,
      scaledRoles: scaled,
    };
  }
  // The optional roles are parked only here: Tilt and the forwarder are gone,
  // the six roles are scaled, and only a known exact UID is ever mutated. The
  // API is parked FIRST, then the Worker through its existing owner; both
  // outcomes are kept even when the first fails.
  let apiFailure = null;
  let apiOutcome = null;
  if (apiPresent) {
    apiOutcome = runApiPark();
    if (!apiOutcome.ok) apiFailure = apiOutcome;
  }
  let agentFailure = null;
  if (agentRecord) {
    agentFailure =
      agentRecord.deploymentUid === null
        ? { ok: false, reason: 'agent_worker_unconfirmed' }
        : runAgentPark();
    if (agentFailure.ok) agentFailure = null;
  }
  const desired = readDesired(input.owner.namespace);
  const leftover = desiredLeftoverRoles(
    desired,
    agentRecord,
    input.apiFoundationRecord,
  );
  if (apiFailure || agentFailure || leftover.length > 0) {
    writeEnvironmentSession(input.sessionRoot, {
      ...session,
      processesStopped: signalled || session.processesStopped === true,
      parkIncomplete: true,
      released: false,
      parked: false,
      scaledRoles: scaled,
    });
    return {
      ok: false,
      released: false,
      signalled,
      scaled: true,
      reason:
        apiFailure?.reason ??
        agentFailure?.reason ??
        (!agentRecord && leftover.includes(OPTIONAL_AGENT_ROLE)
          ? 'unexpected_optional_resource'
          : input.apiFoundationRecord === null &&
              leftover.includes(OPTIONAL_API_ROLE)
            ? 'unexpected_api_resource'
            : 'replicas_not_zero'),
      tenantIdentity,
      ...(leftover.length > 0 ? { leftoverRoles: leftover } : {}),
      ...(apiFailure && agentFailure
        ? { secondaryFailure: agentFailure.reason }
        : {}),
      ...apiReport(apiOutcome),
    };
  }
  // S2 barrier after process stop and scale, before any release.
  let releaseBase = session;
  if (barrierFn) {
    const fenced = runD08Barrier();
    if (!fenced.ok)
      return d08BarrierFailure(fenced, true, {
        processesStopped: signalled || session.processesStopped === true,
        scaledRoles: scaled,
      });
    if (d08Held) {
      // Disabled metadata with the proven final generations, still unreleased.
      const disabled = {
        ...session,
        d08Fixture: {
          ...session.d08Fixture,
          phase: 'disabled',
          roles: {
            api: { ...fenced.roles.api },
            web: { ...fenced.roles.web },
          },
        },
        stopped: true,
        processesStopped: true,
        parked: false,
        released: false,
        parkIncomplete: true,
      };
      let persisted = false;
      try {
        persisted = persist(disabled, true).ok === true;
      } catch {
        persisted = false;
      }
      if (!persisted) {
        return {
          ok: false,
          released: false,
          signalled,
          scaled: true,
          reason: 'd08_disabled_not_persisted',
          tenantIdentity,
          scaledRoles: scaled,
        };
      }
      releaseBase = disabled;
    }
  }
  if (input.clearReservation) {
    const lostRelease = custodyLost();
    if (lostRelease)
      return { ...lostRelease, signalled, scaled: true, scaledRoles: scaled };
    try {
      input.clearReservation(input.owner);
      ownerReleased = true;
    } catch (error) {
      if (!d08Held) throw error;
      return {
        ok: false,
        released: false,
        signalled,
        scaled: true,
        reason: 'd08_reservation_not_cleared',
        tenantIdentity,
        scaledRoles: scaled,
      };
    }
  }
  // The retained optional record stays in the registry; the session selection
  // belongs only to an active launch and is dropped on a verified park.
  const {
    agentWorker: _released,
    apiFoundation: _apiReleased,
    ...releasedSession
  } = releaseBase;
  const finalSession = {
    ...releasedSession,
    stopped: true,
    parked: true,
    released: true,
    parkIncomplete: false,
    stoppedAt: new Date().toISOString(),
  };
  let d08HandoffRemoved;
  if (d08Held) {
    let finalOk = false;
    try {
      finalOk = persist(finalSession, true).ok === true;
    } catch {
      finalOk = false;
    }
    if (!finalOk) {
      // Disabled metadata is inert; no success, no handoff deletion.
      return {
        ok: false,
        released: false,
        signalled,
        scaled: true,
        reason: 'd08_release_not_persisted',
        tenantIdentity,
        scaledRoles: scaled,
      };
    }
    try {
      d08HandoffRemoved =
        custodyGuard().ok &&
        typeof input.d08Cleanup === 'function' &&
        input.d08Cleanup({ owner: input.owner, session: finalSession }) === true;
    } catch {
      d08HandoffRemoved = false;
    }
  } else if (custodyMode) {
    if (persist(finalSession, true).ok !== true)
      return {
        ok: false,
        released: false,
        signalled,
        scaled: true,
        reason: 'release_not_persisted',
        tenantIdentity,
        scaledRoles: scaled,
      };
  } else {
    writeEnvironmentSession(input.sessionRoot, finalSession);
  }
  return {
    ...(d08Held ? { d08HandoffRemoved } : {}),
    ok: true,
    idempotent: false,
    released: true,
    signalled,
    scaled: true,
    reason: 'parked',
    tenantIdentity,
    ...apiReport(apiOutcome),
  };
}

/**
 * Run one slot-scoped park or launch follow-up under the per-slot operation lock.
 *
 * @param {string} registryRoot
 * @param {string} slotId
 * @param {(handle: { slotId: string, registryRoot: string, isHeld: () => boolean, release: () => void }) => T} fn
 * @param {{ tryOnly?: boolean, lockTimeoutMs?: number }} [options]
 * @returns {T}
 * @template T
 */
export function withSlotEnvironmentOperationLock(
  registryRoot,
  slotId,
  fn,
  options = {},
) {
  // The held handle is passed to fn so a durable-record update can prove it
  // runs under this exact slot lock (never a Promise: release is synchronous).
  const handle = acquireSlotOperationLock({
    registryRoot,
    slotId,
    tryOnly: options.tryOnly ?? true,
    lockTimeoutMs: options.lockTimeoutMs ?? 0,
  });
  try {
    return fn(handle);
  } finally {
    handle.release();
  }
}
