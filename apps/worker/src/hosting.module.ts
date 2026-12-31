// The wiring loaded once telemetry has started.
import { createLogger, type Logger } from '@offscreen/observability';
import { NativeConnection, Runtime, Worker } from '@temporalio/worker';
import { readWorkerConfig } from './config/env.rules.js';
import type { WorkerConfig } from './config/env.schema.js';
import { UnitObservationService } from './host/queue/observation/unit-observation.service.js';
import { TaskQueueService } from './host/queue/task-queue.service.js';
import { TemporalWorkerClient } from './host/queue/temporal-worker.client.js';
import type { RoleDefinition, WorkerSetup } from './host/worker-host.types.js';
import {
  STORY_PLAY_MESSAGES,
  STORY_PLAY_TRACE_SCOPES,
} from './roles/story-play-records.rules.js';
import { createStoryPlayRole } from './roles/story-play.module.js';

/** The compiled roles by name; a process runs the one its settings name (WRK-1). */
const roles = {
  'story-play': toStoryPlayRole,
} as const;

export function createWorkerLogger(level: string): Logger {
  return createLogger({ serviceName: 'game-worker', level });
}

export function readSettings(
  env: Record<string, string | undefined>,
): WorkerSetup {
  const config = readWorkerConfig(env);
  return { host: config, role: roles[config.WORKER_ROLE](env, config) };
}

function toStoryPlayRole(
  env: Record<string, string | undefined>,
  config: WorkerConfig,
): RoleDefinition {
  return {
    drainMs: config.WORKER_SHUTDOWN_GRACE_MS,
    messages: STORY_PLAY_MESSAGES,
    traceScopes: STORY_PLAY_TRACE_SCOPES,
    sourcePart: 'temporal worker',
    compose: (reports) =>
      createStoryPlayRole(env, config, reports, () =>
        createTaskQueue(config, reports.logger),
      ),
  };
}

function createTaskQueue(
  settings: WorkerConfig,
  logger: Logger,
): TaskQueueService {
  return new TaskQueueService(
    new TemporalWorkerClient(Runtime, NativeConnection, Worker),
    new UnitObservationService(logger),
    settings,
  );
}
