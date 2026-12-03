/**
 * temporal-probe role: one provider-free Worker on a dedicated task queue.
 *
 * Startup cancellation limitation: if shutdown arrives while native Worker.create is
 * already pending, the host may briefly enter polling when creation completes. The role
 * still returns the acquired handle so bootstrap can close it without entering serving state.
 * Cancellation is not atomic across native Worker creation.
 */
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { openTemporalWorkerHost, type TemporalWorkerHost } from '@offscreen/temporal-runtime';
import { Runtime } from '@temporalio/worker';
import type { TemporalProbeWorkerConfig } from '../../config/env.schema.js';
import type { RunningRole } from '../../bootstrap.js';
import { holdProbe, ping } from './activities.js';

export { holdProbe, ping } from './activities.js';

export interface TemporalProbeDeps {
  readonly installRuntime?: () => void;
  readonly openHost?: (options: { address: string; namespace: string }) => Promise<TemporalWorkerHost>;
}

const defaultInstallRuntime = (): void => {
  Runtime.install({ shutdownSignals: [] });
};

const defaultOpenHost = openTemporalWorkerHost;

function abortError(): Error {
  const err = new Error('aborted');
  err.name = 'AbortError';
  return err;
}

function throwIfAborted(signal: AbortSignal): void {
  if (signal.aborted) {
    throw abortError();
  }
}

async function rejectIfAborted(signal: AbortSignal, host?: TemporalWorkerHost): Promise<void> {
  if (!signal.aborted) return;
  const cleanupErr = await safeCloseHost(host);
  throw composeFailure(abortError(), cleanupErr);
}

async function safeCloseHost(host: TemporalWorkerHost | undefined): Promise<unknown> {
  if (host === undefined) return undefined;
  try {
    await host.close();
  } catch (closeErr) {
    return closeErr;
  }
  return undefined;
}

function composeFailure(primary: unknown, cleanup: unknown): unknown {
  if (cleanup === undefined) return primary;
  if (primary === undefined) return cleanup;
  if (primary === cleanup) return primary;
  return new AggregateError([primary, cleanup], 'temporal-probe role failed with cleanup errors');
}

export async function startTemporalProbeRole(
  config: TemporalProbeWorkerConfig,
  signal: AbortSignal,
  deps: TemporalProbeDeps = {},
): Promise<RunningRole> {
  const installRuntime = deps.installRuntime ?? defaultInstallRuntime;
  const openHost = deps.openHost ?? defaultOpenHost;

  await rejectIfAborted(signal);
  throwIfAborted(signal);
  installRuntime();
  throwIfAborted(signal);

  let host: TemporalWorkerHost | undefined;
  host = await openHost({
    address: config.temporalAddress,
    namespace: config.temporalNamespace,
  });

  await rejectIfAborted(signal, host);

  const workflowsPath = join(dirname(fileURLToPath(import.meta.url)), 'workflows.js');
  const workerOptions = {
    taskQueue: config.temporalTaskQueue,
    workflowsPath,
    activities: { ping, holdProbe },
    maxConcurrentActivityTaskExecutions: 4,
    maxConcurrentWorkflowTaskExecutions: 4,
    shutdownGraceTime: Math.floor(config.shutdownTimeoutMs / 2),
    shutdownForceTime: Math.floor(config.shutdownTimeoutMs * 0.8),
  };

  let termination: Promise<void>;
  try {
    ({ termination } = await host.startWorker(workerOptions));
  } catch (err) {
    const cleanupErr = await safeCloseHost(host);
    throw composeFailure(err, cleanupErr);
  }

  const activeHost = host;
  return {
    termination,
    isReady: () => activeHost.getWorkerStatus()?.runState === 'RUNNING',
    close: () => activeHost.close(),
  };
}