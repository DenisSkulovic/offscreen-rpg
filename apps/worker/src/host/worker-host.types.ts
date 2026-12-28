// What the host takes from outside itself. It is loaded only once telemetry has started, so this
// file imports types alone.
import type { Logger } from '@offscreen/observability';
import type { StoryPlayConfig } from '@offscreen/story-play';
import type { WorkerConfig } from '../config/env.schema.js';
import type { TaskQueueService } from './queue/task-queue.service.js';
import type { HostedRole } from './queue/task-queue.types.js';

/** Where a role reports a diagnostic of its own. */
export type RoleLog = (message: string, error?: unknown) => void;

/** What Story Play reports when an attempt ends: identities and codes only (SP-224). */
export type AttemptEnded = NonNullable<StoryPlayConfig['attemptEnded']>;

/** Where a role reports: its own trouble, the ends of attempts and what its packages log. */
export interface RoleReports {
  readonly log: RoleLog;
  readonly attemptEnded: AttemptEnded;
  readonly logger: Pick<Logger, 'warn' | 'error'>;
}

/** The wiring loaded once telemetry has started. */
export interface HostComposition {
  createWorkerLogger(level: string): Logger;
  readSettings(env: Record<string, string | undefined>): WorkerConfig;
  createRole(
    env: Record<string, string | undefined>,
    settings: WorkerConfig,
    reports: RoleReports,
  ): Promise<HostedRole>;
  createTaskQueue(
    settings: WorkerConfig,
    logger: Logger,
  ): Pick<
    TaskQueueService,
    | 'open'
    | 'runWorker'
    | 'shutdown'
    | 'state'
    | 'isServing'
    | 'recordDrain'
    | 'close'
  >;
}
