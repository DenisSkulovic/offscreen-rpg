// The wiring loaded once telemetry has started.
import { createLogger, type Logger } from '@offscreen/observability';
import { NativeConnection, Runtime, Worker } from '@temporalio/worker';
import type { WorkerConfig } from './config/env.schema.js';
import { UnitObservationService } from './host/queue/observation/unit-observation.service.js';
import { TaskQueueService } from './host/queue/task-queue.service.js';
import type { HostedRole } from './host/queue/task-queue.types.js';
import { TemporalWorkerClient } from './host/queue/temporal-worker.client.js';
import type { AttemptEnded, RoleLog } from './host/worker-host.types.js';
import { createStoryPlayRole } from './roles/story-play.module.js';

export { readWorkerConfig as readSettings } from './config/env.rules.js';

/** The compiled roles by name; a process runs the one its settings name (WRK-1). */
const roles = {
  'story-play': createStoryPlayRole,
} as const;

export function createWorkerLogger(level: string): Logger {
  return createLogger({ serviceName: 'game-worker', level });
}

export function createRole(
  env: Record<string, string | undefined>,
  settings: WorkerConfig,
  log: RoleLog,
  attemptEnded: AttemptEnded,
): Promise<HostedRole> {
  return roles[settings.WORKER_ROLE](env, settings, log, attemptEnded);
}

export function createTaskQueue(
  settings: WorkerConfig,
  logger: Logger,
): TaskQueueService {
  return new TaskQueueService(
    new TemporalWorkerClient(Runtime, NativeConnection, Worker),
    new UnitObservationService(logger),
    settings,
  );
}
