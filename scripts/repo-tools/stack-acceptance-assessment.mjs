import { CONTEXT_NAME } from './stack-pins.mjs';
import { assessStackHealth } from './stack-health.mjs';

export const STABLE_ORIGINS = Object.freeze([
  'http://127.0.0.1:3000',
  'http://localhost:3000',
]);

/** @typedef {Parameters<typeof assessAcceptance>[0]} AcceptanceInput */

/** @param {AcceptanceInput} input */
function environmentDiagnostics(input) {
  const diagnostics = [];
  if (input.portConflict === true) {
    diagnostics.push(
      'Refusing acceptance: loopback API port is occupied by a non-owned listener.',
    );
  }
  if (input.composeBootPresent === true) {
    diagnostics.push(
      'Refusing acceptance: an active Compose boot path is present.',
    );
  }
  return diagnostics;
}

/** @param {AcceptanceInput} input */
function playerDiagnostics(input) {
  if (input.healthOnly === true || input.actor == null) {
    return [
      'Refusing acceptance: a green health check without a signed-in player is not acceptance.',
    ];
  }
  if (!input.actor.email || input.actor.role !== 'player') {
    return [
      `Refusing acceptance: play session role must be player; got ${input.actor.role || 'none'}.`,
    ];
  }
  return [];
}

/** @param {AcceptanceInput} input */
function observationDiagnostics(input) {
  const diagnostics = [];
  if (!STABLE_ORIGINS.includes(input.origin ?? '')) {
    diagnostics.push(
      `Refusing acceptance: origin ${input.origin ?? 'null'} is not a stable loopback game origin.`,
    );
  }
  if (input.wrongActorStatus !== 401 && input.wrongActorStatus !== 403) {
    diagnostics.push(
      `Refusing acceptance: wrong actor was not denied (status ${input.wrongActorStatus ?? 'null'}).`,
    );
  }
  if (!input.storyId) {
    diagnostics.push('Refusing acceptance: no story id was observed.');
  }
  if (!input.checkpointId) {
    diagnostics.push('Refusing acceptance: no checkpoint id was observed.');
  }
  return diagnostics;
}

/** @param {AcceptanceInput} input */
function warmRepeatDiagnostics({
  mode,
  preserved,
  actor,
  storyId,
  checkpointId,
}) {
  if (mode !== 'warm') {
    return [];
  }
  const same =
    preserved != null &&
    actor != null &&
    preserved.email === actor.email &&
    preserved.storyId === storyId &&
    preserved.checkpointId === checkpointId;
  return same
    ? []
    : [
        'Refusing acceptance: warm repeat did not preserve story, checkpoint, and identity.',
      ];
}

/**
 * @param {AcceptanceInput} input
 * @returns {string[][]}
 */
function plannedCommands(input) {
  const safeContext =
    input.context === CONTEXT_NAME &&
    input.apiServerAddress === '127.0.0.1' &&
    input.portConflict !== true;
  return safeContext && input.execute === true && input.mode === 'warm'
    ? [['pnpm', 'dev']]
    : [];
}

/**
 * @param {AcceptanceInput} input
 */
function healthObservation(input) {
  return {
    context: input.context,
    apiServerAddress: input.apiServerAddress,
    nodesReady: input.nodesReady !== false,
    memAvailableKib: input.peakMemoryKib ?? null,
    durations: {
      coldMs: input.durations?.coldMs ?? undefined,
      warmMs: input.durations?.warmMs ?? undefined,
    },
    migration: input.migration,
    deployments: input.deployments,
    pinnedObjectPresent: input.pinnedObjectPresent !== false,
    importRoots: input.importRoots ?? null,
    repeatStart: input.mode === 'warm',
  };
}

/**
 * @param {{
 *   mode: 'check' | 'cold' | 'warm',
 *   execute?: boolean,
 *   context: string | null,
 *   apiServerAddress: string,
 *   portConflict?: boolean,
 *   nodesReady?: boolean,
 *   migration: 'absent' | 'running' | 'complete' | 'failed',
 *   deployments: Array<{ namespace: string, name: string, ready: boolean }>,
 *   pinnedObjectPresent?: boolean,
 *   importRoots?: { world: string, rule: string, start: string } | null,
 *   composeBootPresent?: boolean,
 *   origin?: string | null,
 *   actor?: { email: string, role: string } | null,
 *   healthOnly?: boolean,
 *   wrongActorStatus?: number | null,
 *   storyId?: string | null,
 *   checkpointId?: string | null,
 *   durations?: { coldMs?: number | null, warmMs?: number | null },
 *   peakMemoryKib?: number | null,
 *   preserved?: { email: string, storyId: string, checkpointId: string } | null,
 * }} input
 */
export function assessAcceptance(input) {
  const health = assessStackHealth(healthObservation(input));
  const unique = [
    ...new Set([
      ...health.cluster.diagnostics,
      ...health.service.diagnostics,
      ...health.playable.diagnostics,
      ...environmentDiagnostics(input),
      ...playerDiagnostics(input),
      ...observationDiagnostics(input),
      ...warmRepeatDiagnostics(input),
    ]),
  ];
  return {
    ok: unique.length === 0,
    exitCode: unique.length === 0 ? 0 : 1,
    mode: input.mode,
    diagnostics: unique,
    commands: unique.length === 0 ? plannedCommands(input) : [],
    dataReset: false,
    durations: {
      coldMs: input.durations?.coldMs ?? null,
      warmMs: input.durations?.warmMs ?? null,
    },
    peakMemoryKib: input.peakMemoryKib ?? null,
  };
}
