// Runs this process's one role and records its lifecycle. Loaded after telemetry has started.
import { createLogger, type Logger } from '@offscreen/observability';
import type { ActivityReport } from '@offscreen/story-play/activities';
import { ConfigurationError, readWorkerConfig } from './config/env.schema.js';
import { createStoryPlayRole } from './roles/story-play.js';
import { runTemporalWorker } from './transports/temporal.js';
import { currentUnit } from './units.js';

type RoleLog = (message: string, error?: unknown) => void;
type ReportActivity = (report: ActivityReport) => void;

/** The role's own messages that are logged as written. Any other becomes `worker diagnostic`. */
const ROLE_DIAGNOSTICS: ReadonlySet<string> = new Set([
  'database connection error',
  'redis error',
  'redis connection error',
  'story play opening start failed; left to the reconciler',
  'story play reconciliation of a row failed',
  'story play attempt start failed; left to the reconciler',
  'agent_tracing_config_invalid',
  'agent_tracing_span_rejected',
  'agent_tracing_shutdown_failed',
  'agent_tracing_start_failed',
]);

async function runRole(
  log: RoleLog,
  reportActivity: ReportActivity,
): Promise<void> {
  const config = readWorkerConfig(process.env);

  switch (config.WORKER_ROLE) {
    case 'story-play': {
      const role = await createStoryPlayRole(config, log, reportActivity);
      await runTemporalWorker(config, role);
      break;
    }
  }
}

/**
 * Resolves to whether the workload succeeded. Log records are exported, so they hold only
 * fixed text and the fields of an `ActivityReport`: nothing from an error.
 */
export async function hostWorker(
  logger: Logger,
  work: (log: RoleLog, reportActivity: ReportActivity) => Promise<void>,
): Promise<boolean> {
  logger.info('worker starting');
  try {
    await work(
      (message) => {
        logger.error(
          ROLE_DIAGNOSTICS.has(message) ? message : 'worker diagnostic',
        );
      },
      ({ event, ...fields }) => {
        // The role's `activity` field is the unit kind; the source adds the rest of its identity.
        const unit = currentUnit();
        logger[event === 'failed' ? 'error' : 'info'](
          unit === undefined
            ? fields
            : {
                ...fields,
                role: unit.role,
                system: unit.system,
                source: unit.source,
                unitId: unit.unitId,
                attempt: unit.attempt,
              },
          `activity ${event}`,
        );
      },
    );
    logger.info('worker stopped');
    return true;
  } catch (error) {
    // stderr is not exported; a configuration refusal names variables only.
    if (error instanceof ConfigurationError) {
      console.error(error.message);
    }
    logger.error('worker failed');
    return false;
  }
}

export function run(level: string): Promise<boolean> {
  const logger = createLogger({ serviceName: 'game-worker', level });
  return hostWorker(logger, runRole);
}
