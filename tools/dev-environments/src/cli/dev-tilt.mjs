#!/usr/bin/env node
import { spawnSync } from 'node:child_process';
import { homedir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  attachUnattachedEnvironment,
  isAllocatorRefusal,
  probeLoopbackPortBindableSync,
  reserveUnattachedEnvironment,
} from '../domain/dev-worktree-allocator.mjs';
import { readRegistryJson, refusal } from '../domain/dev-worktree-registry.mjs';
import {
  readBoundedStdin,
  runAgentCommand,
} from '../application/dev-agent-client.mjs';
import { runApiOperatorCommand } from '../application/dev-api-foundation-client.mjs';
import { printDevStatus } from '../application/dev-status.mjs';
import { collectApiFoundationStatusInput } from '../application/dev-status.mjs';
import { verifyAdmittedApiImage } from '../../../../infra/images/distribution/kind-image-loader.mjs';
import { collectAgentWorkerStatusInput } from '../application/dev-agent-status.mjs';
import { readProcessStartTicks } from '../domain/dev-process-identity.mjs';
import {
  readD08Handoff,
  validateD08SessionFixture,
} from '../domain/d08-fixture.mjs';
import { observeD08Ready } from '../application/d08-ready.mjs';
import {
  classifyD08Inventory,
  inspectD08Layout,
  readD08Inventory,
} from '../application/d08-zero-barrier.mjs';
import {
  AGENT_COMMANDS,
  API_COMMANDS,
  environmentSessionRoot,
  isAllocatorRefusal as isSelectionRefusal,
  parseDevCliArgs,
  observeV2SessionOwnership,
  readEnvironmentSession,
  readEnvironmentSessionState,
  readLegacyDevSession,
  resolveDevEnvironmentSelection,
} from '../domain/dev-environment-session.mjs';
import {
  devWorktreeRegistryRoot,
  readDevSession,
  runDevEnvironmentStop,
  runDevTiltLaunch,
} from '../application/dev-lifecycle.mjs';

const REPO_ROOT = resolve(
  dirname(fileURLToPath(import.meta.url)),
  '../../../../',
);

function pidAlive(pid) {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

async function runDevTiltCli() {
  await runDevTiltLaunch();
}

function runDevStatusCli() {
  const worktree = REPO_ROOT;
  const session = readDevSession(worktree);
  const code = printDevStatus(worktree, { pullSlotReceipts: true });
  if (code !== 0) {
    if (!session) {
      console.error(
        'No dev session for this worktree. Start one with: pnpm dev',
      );
    }
    process.exit(code);
  }
}

/**
 * @param {{ slotId: string, ports: { game: number, control: number, tilt: number, spare: number } }} record
 */
export function formatReservedEnvironmentLine(record) {
  const { game, control, tilt, spare } = record.ports;
  return `${record.slotId} game=${game} control=${control} tilt=${tilt} spare=${spare} RESERVED / UNATTACHED / UNPROVISIONED`;
}

/**
 * @param {{ slotId: string }} record
 */
export function formatAttachedEnvironmentLine(record) {
  return `${record.slotId} ATTACHED / UNPROVISIONED`;
}

/**
 * @param {{
 *   registryRoot?: string,
 *   reserve?: typeof reserveUnattachedEnvironment,
 *   reserveDeps?: import('../domain/dev-worktree-allocator.mjs').DevWorktreeAllocatorDeps,
 *   log?: (line: string) => void,
 *   exit?: (code: number) => void,
 * }} [deps]
 */
export function runDevReserveCli(deps = {}) {
  const registryRoot = deps.registryRoot ?? devWorktreeRegistryRoot();
  const reserve = deps.reserve ?? reserveUnattachedEnvironment;
  const log = deps.log ?? ((line) => console.log(line));
  const exit = deps.exit ?? ((code) => process.exit(code));
  try {
    const record = reserve(registryRoot, deps.reserveDeps);
    log(formatReservedEnvironmentLine(record));
    exit(0);
  } catch (error) {
    if (isAllocatorRefusal(error)) {
      console.error(`${error.id}: ${error.message}`);
      exit(1);
      return;
    }
    throw error;
  }
}

/**
 * @param {string} instance
 * @param {{
 *   worktree?: string,
 *   registryRoot?: string,
 *   attach?: typeof attachUnattachedEnvironment,
 *   attachDeps?: import('../domain/dev-worktree-allocator.mjs').AttachUnattachedEnvironmentDeps,
 *   log?: (line: string) => void,
 *   exit?: (code: number) => void,
 * }} [deps]
 */
export function runDevAttachCli(instance, deps = {}) {
  const registryRoot = deps.registryRoot ?? devWorktreeRegistryRoot();
  const worktree = deps.worktree ?? REPO_ROOT;
  const attach = deps.attach ?? attachUnattachedEnvironment;
  const log = deps.log ?? ((line) => console.log(line));
  const exit = deps.exit ?? ((code) => process.exit(code));
  const attachDeps = {
    isPortAvailable: probeLoopbackPortBindableSync,
    processDeps: {
      pidAlive,
      readStartTicks: (pid) => readProcessStartTicks(pid),
    },
    readLegacySession: readLegacyDevSession,
    ...deps.attachDeps,
  };
  try {
    const record = attach(worktree, registryRoot, instance, attachDeps);
    log(formatAttachedEnvironmentLine(record));
    exit(0);
  } catch (error) {
    if (isAllocatorRefusal(error)) {
      console.error(`${error.id}: ${error.message}`);
      exit(1);
      return;
    }
    throw error;
  }
}

/**
 * Inert launch input: the validated optional selection rides to
 * runDevTiltLaunch, which ignores it until T03/T04 wire the receiving side.
 *
 * @param {{ record: unknown, agentWorker?: unknown, apiFoundation?: unknown, d08Fixture?: unknown }} selection
 * @param {{ worktree: string, registryRoot: string }} base
 */
export function buildTiltLaunchInput(selection, base) {
  const input = {
    owner: selection.record,
    worktree: base.worktree,
    registryRoot: base.registryRoot,
  };
  const withAgent = selection.agentWorker
    ? { ...input, agentWorkerSelection: selection.agentWorker }
    : input;
  const withApi = selection.apiFoundation
    ? { ...withAgent, apiFoundationSelection: selection.apiFoundation }
    : withAgent;
  return selection.d08Fixture
    ? { ...withApi, d08FixtureSelection: selection.d08Fixture }
    : withApi;
}

/**
 * agent-submit | agent-reconcile | agent-get through the owned exec route.
 * stdin (submit/reconcile only) is read bounded before any lock is taken.
 * Prints exactly one JSON classification line; never the payload. Returns the
 * process exit code (0 only for a verified completed/denied result).
 *
 * @param {{ command: string, instance: string, agentArgs: { uuid: string, runUuid: string | null } }} parsed
 * @param {{
 *   registryRoot?: string,
 *   checkout?: string,
 *   stdin?: AsyncIterable<Uint8Array | string>,
 *   log?: (line: string) => void,
 *   deps?: object,
 * }} [options]
 */
export async function runDevAgentCommandCli(parsed, options = {}) {
  if (!parsed.instance || !parsed.agentArgs) {
    throw refusal(
      'invalid-arguments',
      `${parsed.command} requires --instance and UUID arguments.`,
    );
  }
  const needsPayload = parsed.command !== 'agent-get';
  const payload = needsPayload
    ? await readBoundedStdin(options.stdin ?? process.stdin)
    : '';
  const outcome = await runAgentCommand(parsed, {
    registryRoot: options.registryRoot ?? devWorktreeRegistryRoot(),
    checkout: options.checkout ?? REPO_ROOT,
    payload,
    deps: options.deps,
  });
  (options.log ?? ((line) => console.log(line)))(outcome.line);
  return outcome.exitCode;
}

/**
 * api-submit | api-reconcile | api-get through the owned API exec route.
 * stdin (submit/reconcile only) is read bounded before any lock is taken. No proof,
 * mismatch or burst path exists here; different-input reconcile is refused by the
 * owner function with zero HTTP calls. Prints one static JSON line; never input.
 *
 * @param {{ command: string, instance: string, apiArgs: { uuid: string, runUuid: string | null } }} parsed
 * @param {{ registryRoot?: string, checkout?: string, stdin?: AsyncIterable<Uint8Array | string>, log?: (line: string) => void, deps?: object }} [options]
 */
export async function runDevApiCommandCli(parsed, options = {}) {
  if (
    !parsed.instance ||
    !parsed.apiArgs ||
    !API_COMMANDS.includes(parsed.command)
  ) {
    throw refusal(
      'invalid-arguments',
      `${parsed.command} requires --instance and UUID arguments.`,
    );
  }
  const verb = parsed.command.slice('api-'.length);
  const input =
    verb === 'get'
      ? undefined
      : await readBoundedStdin(options.stdin ?? process.stdin);
  const result = await runApiOperatorCommand(
    {
      registryRoot: options.registryRoot ?? devWorktreeRegistryRoot(),
      slotId: parsed.instance,
      verb,
      missionId: parsed.apiArgs.uuid,
      ...(verb === 'get' ? { runId: parsed.apiArgs.runUuid } : { input }),
    },
    { checkout: options.checkout ?? REPO_ROOT, ...(options.deps ?? {}) },
  );
  (options.log ?? ((line) => console.log(line)))(JSON.stringify(result));
  return result.exitCode;
}

/**
 * Selected v2 status: read-only. Supplies the real optional-worker input
 * (durable record, current session, frozen manifest, live observation) to
 * printDevStatus; classification stays in classifyAgentWorker.
 *
 * @param {{ record: { slotId: string, namespace: string, worktreePath: string } }} selection
 * @param {{
 *   registryRoot?: string,
 *   readSession?: typeof readEnvironmentSession,
 *   run?: (args: string[]) => any,
 *   print?: typeof printDevStatus,
 *   log?: (line: string) => void,
 *   resolveImageIds?: (image: string) => string[],
 *   statusDeps?: object,
 * }} [options]
 * @returns {number}
 */
export function runDevSelectedStatusCli(selection, options = {}) {
  const registryRoot = options.registryRoot ?? devWorktreeRegistryRoot();
  const sessionRoot = environmentSessionRoot(registryRoot);
  const owner = selection.record;
  const run =
    options.run ?? ((args) => spawnSync('kubectl', args, { encoding: 'utf8' }));
  const log = options.log ?? ((line) => console.log(line));
  let session = null;
  if (options.readSession) {
    try {
      session = options.readSession(sessionRoot, owner.slotId);
    } catch {
      log(
        `Status not ready: ${owner.slotId} session unreadable (read error, not absent).`,
      );
      return 2;
    }
  } else {
    const read = readEnvironmentSessionState(sessionRoot, owner.slotId);
    if (read.state === 'unreadable' || read.state === 'corrupt') {
      log(
        `Status not ready: ${owner.slotId} session ${read.state} (${read.reason}).`,
      );
      return 2;
    }
    session = read.state === 'present' ? read.session : null;
  }
  // Shared read-only authority; any pending spawn is unknown, never ready.
  const observed = observeV2SessionOwnership({
    owner,
    session,
    processDeps: options.processDeps,
  });
  if (observed.state !== 'active' && observed.state !== 'parked') {
    log(
      `Status not ready: ${owner.slotId} ${observed.state} (${observed.reason}).`,
    );
    return 2;
  }
  // Fresh read-only layout under existing ownership, even without metadata.
  let fixture = null;
  if (session && session.d08Fixture !== undefined) {
    try {
      fixture = validateD08SessionFixture(session, owner);
    } catch {
      log(`Status not ready: ${owner.slotId} D08 fixture metadata invalid.`);
      return 2;
    }
  }
  let layoutState;
  let inventory;
  try {
    inventory = (options.readD08Inventory ?? readD08Inventory)(owner, {
      run: options.d08Run ?? run,
    });
    const lay = inspectD08Layout(
      owner,
      inventory,
      fixture?.namespaceUid ?? owner.resourceUids?.namespace ?? null,
    );
    if (!lay.ok) {
      log(`Status not ready: ${owner.slotId} D08 layout ${lay.reason}.`);
      return 2;
    }
    layoutState = lay.state;
  } catch {
    log(`Status not ready: ${owner.slotId} D08 layout unobservable.`);
    return 2;
  }
  const ordinary = !fixture || fixture.phase === 'disabled';
  if (ordinary) {
    if (layoutState !== 'absent' && layoutState !== 'disabled') {
      log(`Status not ready: ${owner.slotId} D08 ${layoutState} residue without active metadata.`);
      return 2;
    }
    if (observed.state === 'parked') {
      const zero = classifyD08Inventory(owner, inventory);
      if (!zero.ok || (zero.state !== 'absent' && zero.state !== 'disabled')) {
        log(`Status not ready: ${owner.slotId} parked without S2 zero.`);
        return 2;
      }
    }
  } else if (layoutState !== 'selected') {
    log(`Status not ready: ${owner.slotId} D08 layout ${layoutState} for ${fixture.phase} metadata.`);
    return 2;
  }
  // D08 same-launch proof: pending/park-incomplete is never ready; active
  // only when the exact current launch observation also succeeds.
  if (fixture) {
    if (fixture && fixture.phase !== 'disabled') {
      if (fixture.phase !== 'active' || observed.state !== 'active') {
        log(
          `Status not ready: ${owner.slotId} D08 fixture ${fixture.phase} (${observed.state}).`,
        );
        return 2;
      }
      let ready;
      try {
        const handoff = (options.readD08Handoff ?? readD08Handoff)(
          sessionRoot,
          session,
          owner,
          fixture.namespaceUid,
        );
        ready = (options.observeD08Ready ?? observeD08Ready)({
          owner,
          session,
          handoff,
          run,
          ...(options.resolveImageIds
            ? { resolveImageIds: options.resolveImageIds }
            : {}),
        });
      } catch {
        ready = { ok: false, reason: 'handoff-unreadable' };
      }
      if (!ready.ok) {
        log(
          `Status not ready: ${owner.slotId} D08 launch not proven (${ready.reason}).`,
        );
        return 2;
      }
    }
  }
  const agentWorker = collectAgentWorkerStatusInput({
    owner,
    registryRoot,
    sessionRoot,
    session,
    run,
    ...(options.verifyImage ? { verifyImage: options.verifyImage } : {}),
  });
  const apiFoundation = (
    options.collectApiStatus ?? collectApiFoundationStatusInput
  )({
    owner,
    registryRoot,
    session,
    run,
    ownership: observed,
    verifyImage: options.verifyApiImage ?? verifyAdmittedApiImage,
    ...(options.apiSlotLock ? { slotLock: options.apiSlotLock } : {}),
  });
  return (options.print ?? printDevStatus)(owner.worktreePath, {
    session,
    pullSlotReceipts: true,
    execKubectl: run,
    namespace: owner.namespace,
    ...(options.resolveImageIds
      ? { resolveImageIds: options.resolveImageIds }
      : {}),
    ...(options.log ? { log: options.log } : {}),
    ...(agentWorker ? { agentWorker } : {}),
    ...(apiFoundation ? { apiFoundation } : {}),
    ...options.statusDeps,
  });
}

async function runDevStopCli(selection) {
  await runDevEnvironmentStop(selection, { worktree: REPO_ROOT });
}

const invokedAsScript =
  process.argv[1] &&
  resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (invokedAsScript) {
  let parsed;
  try {
    parsed = parseDevCliArgs(process.argv);
  } catch (error) {
    if (isSelectionRefusal(error)) {
      console.error(`${error.id}: ${error.message}`);
      process.exit(1);
    }
    throw error;
  }
  if (AGENT_COMMANDS.includes(parsed.command)) {
    try {
      if (readRegistryJson(devWorktreeRegistryRoot())?.version !== 2) {
        throw refusal(
          'agent-worker-registry-version',
          `${parsed.command} requires registry v2.`,
        );
      }
      process.exitCode = await runDevAgentCommandCli(parsed);
    } catch (error) {
      if (isSelectionRefusal(error)) {
        console.error(`${error.id}: ${error.message}`);
        process.exit(1);
      }
      throw error;
    }
  } else if (API_COMMANDS.includes(parsed.command)) {
    try {
      if (readRegistryJson(devWorktreeRegistryRoot())?.version !== 2) {
        throw refusal(
          'api-foundation-registry-version',
          `${parsed.command} requires registry v2.`,
        );
      }
      process.exitCode = await runDevApiCommandCli(parsed);
    } catch (error) {
      if (isSelectionRefusal(error)) {
        console.error(`${error.id}: ${error.message}`);
        process.exit(1);
      }
      throw error;
    }
  } else if (parsed.command === 'reserve') {
    runDevReserveCli();
  } else if (parsed.command === 'attach') {
    runDevAttachCli(parsed.instance);
  } else {
    const registryRoot = devWorktreeRegistryRoot();
    const registry = readRegistryJson(registryRoot);
    const registryV2 = registry?.version === 2;
    if (parsed.apiFoundation && !registryV2) {
      console.error(
        'api-foundation-registry-version: --api-foundation requires registry v2; v1 slots are not migrated.',
      );
      process.exit(1);
    }
    if (parsed.agentWorker && !registryV2) {
      console.error(
        'agent-worker-registry-version: --agent-worker requires registry v2; v1 slots are not migrated.',
      );
      process.exit(1);
    }
    if (!registryV2 && parsed.command === 'up' && !parsed.instance) {
      await runDevTiltCli();
    } else if (!registryV2 && parsed.command === 'status' && !parsed.instance) {
      runDevStatusCli();
    } else if (!registryV2 && parsed.command === 'stop' && !parsed.instance) {
      await runDevStopCli(null);
    } else {
      let selection;
      try {
        selection = resolveDevEnvironmentSelection({
          command: parsed.command,
          instance: parsed.instance,
          agentWorker: parsed.agentWorker ?? null,
          apiFoundation: parsed.apiFoundation ?? null,
          ...(parsed.d08FixtureFile
            ? { d08FixtureFile: parsed.d08FixtureFile }
            : {}),
          worktree: REPO_ROOT,
          registryRoot,
          processDeps: {
            pidAlive,
            readStartTicks: (pid) => readProcessStartTicks(pid),
          },
        });
      } catch (error) {
        if (isSelectionRefusal(error)) {
          console.error(`${error.id}: ${error.message}`);
          process.exit(1);
        }
        throw error;
      }
      if (selection.action === 'up') {
        await runDevTiltLaunch(
          buildTiltLaunchInput(selection, {
            worktree: REPO_ROOT,
            registryRoot,
          }),
        );
      } else if (selection.action === 'status') {
        const code = runDevSelectedStatusCli(selection);
        process.exit(code);
      } else if (selection.action === 'stop') {
        await runDevStopCli(selection);
      }
    }
  }
}
