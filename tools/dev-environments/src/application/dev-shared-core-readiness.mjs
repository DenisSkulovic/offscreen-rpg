/**
 * Read-only verification that shared dev platform cores are ready before slot SQL.
 * Does not run platform ensure; slot startup assumes cores were installed separately.
 */

import { runPlatformCommand } from '../../../../infra/platform/common/commands.mjs';
import { statusObjectStorage } from '../../../../infra/platform/object-storage/providers/seaweedfs/install.mjs';
import { observeDevPostgresReady } from '../../../../infra/platform/postgres/readiness.mjs';
import { observeTemporalReady } from '../../../../infra/platform/temporal/readiness.mjs';

/**
 * @param {(command: string, args: string[], options?: { input?: string, timeoutMs?: number }) => { status: number | null, stdout?: string, stderr?: string, timedOut?: boolean, missing?: boolean }} run
 */
export function adaptRunForPlatform(run) {
  return (command, args, options = {}) => {
    const timeoutMs = options.timeoutMs ?? 30_000;
    const result = run(command, args, { ...options, timeoutMs });
    const timedOut =
      typeof result === 'object' &&
      result !== null &&
      'timedOut' in result &&
      result.timedOut === true;
    const missing = result.missing === true;
    return {
      ok: !timedOut && !missing && result.status === 0,
      status: result.status,
      stdout: result.stdout ?? '',
      stderr: result.stderr ?? '',
      timedOut,
      missing,
      timeoutMs,
    };
  };
}

/**
 * @param {(command: string, args: string[]) => { status: number | null, stdout?: string, stderr?: string }} run
 */
export function sampleCnpgReady(run) {
  return observeDevPostgresReady({ run: adaptRunForPlatform(run) });
}

/**
 * @param {{ state: string, reason?: string }} status
 */
export function objectStoreReadinessFromNativeState(status) {
  return { ok: status.state === 'native-noop', detail: status.reason };
}

/**
 * @param {(command: string, args: string[]) => { status: number | null, stdout?: string, stderr?: string }} run
 */
export function sampleObjectStoreReady(run) {
  const status = statusObjectStorage('dev', { run: adaptRunForPlatform(run) });
  return objectStoreReadinessFromNativeState(status);
}

/**
 * @param {(command: string, args: string[]) => { status: number | null, stdout?: string, stderr?: string }} run
 */
export function sampleTemporalReady(run) {
  return observeTemporalReady('dev', { run: adaptRunForPlatform(run) });
}

/**
 * @param {{
 *   run?: (command: string, args: string[]) => { status: number | null, stdout?: string, stderr?: string },
 *   verifyCnpg?: () => { ok: boolean, detail?: string },
 *   verifyObjectStore?: () => { ok: boolean, detail?: string },
 *   verifyTemporal?: () => { ok: boolean, detail?: string },
 * }} [deps]
 */
export async function verifySharedCoreReadiness(deps = {}) {
  const run = deps.run ?? runPlatformCommand;
  const cnpg = deps.verifyCnpg?.() ?? sampleCnpgReady(run);
  if (!cnpg.ok) {
    return cnpg;
  }
  const objectStore = deps.verifyObjectStore?.() ?? sampleObjectStoreReady(run);
  if (!objectStore.ok) {
    return objectStore;
  }
  const temporal = deps.verifyTemporal?.() ?? sampleTemporalReady(run);
  return temporal;
}
