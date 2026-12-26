// What the host and the queue read of the settings, each value unlike any default.
import { readWorkerConfig } from '../../src/config/env.rules.js';
import type { WorkerConfig } from '../../src/config/env.schema.js';
import { env } from './env.js';

export const settings = (given: Partial<WorkerConfig> = {}): WorkerConfig => ({
  ...readWorkerConfig(env),
  TEMPORAL_ADDRESS: '127.0.0.1:1',
  TEMPORAL_NAMESPACE: 'ns',
  TEMPORAL_TASK_QUEUE: 'queue',
  WORKER_DEPLOYMENT_NAME: 'deployment',
  WORKER_BUILD_ID: 'build-1',
  WORKER_ACTIVITY_SLOTS: 7,
  WORKER_WORKFLOW_SLOTS: 9,
  WORKER_SHUTDOWN_GRACE_MS: 1234,
  WORKER_SHUTDOWN_CANCEL_MS: 100,
  WORKER_SHUTDOWN_CLEANUP_MS: 700,
  HEALTH_HOST: '127.0.0.2',
  HEALTH_READY_TIMEOUT_MS: 1000,
  HEALTH_PORT: 8082,
  ...given,
});
