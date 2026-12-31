// The wiring loaded once telemetry has started.
import { createStripeClient } from '@offscreen/billing';
import { createLogger, type Logger } from '@offscreen/observability';
import { NativeConnection, Runtime, Worker } from '@temporalio/worker';
import { readWorkerConfig } from './config/env.rules.js';
import type {
  BillingSettings,
  ChosenRole,
  StoryPlaySettings,
} from './config/env.schema.js';
import { AmqpConnectClient } from './host/amqp/amqp-connect.client.js';
import { AmqpQueueService } from './host/amqp/amqp-queue.service.js';
import type { AmqpQueueSettings } from './host/amqp/amqp.types.js';
import { UnitObservationService } from './host/observation/unit-observation.service.js';
import { TaskQueueService } from './host/queue/task-queue.service.js';
import { TemporalWorkerClient } from './host/queue/temporal-worker.client.js';
import type { RoleDefinition, WorkerSetup } from './host/worker-host.types.js';
import {
  STORY_PLAY_MESSAGES,
  STORY_PLAY_TRACE_SCOPES,
} from './roles/story-play-records.rules.js';
import { BILLING_MESSAGES } from './roles/billing-records.rules.js';
import { createBillingRole } from './roles/billing.module.js';
import { createStoryPlayRole } from './roles/story-play.module.js';

export function createWorkerLogger(level: string): Logger {
  return createLogger({ serviceName: 'game-worker', level });
}

export function readSettings(
  env: Record<string, string | undefined>,
): WorkerSetup {
  const config = readWorkerConfig(env);
  return {
    host: config.host,
    roles: config.roles.map((chosen) => toRole(env, chosen)),
  };
}

/** How each compiled role is put together. */
function toRole(
  env: Record<string, string | undefined>,
  chosen: ChosenRole,
): RoleDefinition {
  return chosen.name === 'story-play'
    ? toStoryPlayRole(env, chosen.settings)
    : toBillingRole(env, chosen.settings);
}

function toStoryPlayRole(
  env: Record<string, string | undefined>,
  settings: StoryPlaySettings,
): RoleDefinition {
  return {
    name: 'story-play',
    drainMs: settings.WORKER_SHUTDOWN_GRACE_MS,
    messages: STORY_PLAY_MESSAGES,
    traceScopes: STORY_PLAY_TRACE_SCOPES,
    sourcePart: 'temporal worker',
    compose: (reports) =>
      createStoryPlayRole(env, settings, reports, () =>
        createTaskQueue(settings, reports.logger),
      ),
  };
}

function createTaskQueue(
  settings: StoryPlaySettings,
  logger: Logger,
): TaskQueueService {
  return new TaskQueueService(
    new TemporalWorkerClient(Runtime, NativeConnection, Worker),
    new UnitObservationService(logger),
    settings,
    'story-play',
  );
}

function toBillingRole(
  env: Record<string, string | undefined>,
  settings: BillingSettings,
): RoleDefinition {
  return {
    name: 'billing',
    drainMs: settings.BILLING_WORKER_DRAIN_MS,
    messages: BILLING_MESSAGES,
    traceScopes: [],
    sourcePart: 'rabbitmq',
    compose: (reports) =>
      createBillingRole(env, settings, reports, {
        createQueue: (queue) => createAmqpQueue(queue, reports.logger),
        createStripe: createStripeClient,
      }),
  };
}

function createAmqpQueue(
  settings: AmqpQueueSettings,
  logger: Logger,
): AmqpQueueService {
  return new AmqpQueueService(
    new AmqpConnectClient(),
    new UnitObservationService(logger),
    settings,
    'billing',
  );
}
