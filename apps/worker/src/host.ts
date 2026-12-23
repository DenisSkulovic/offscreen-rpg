// Runs this process's one role and records its lifecycle. Loaded after telemetry has started.
import { createLogger, type Logger } from '@offscreen/observability';
import type { StoryPlayConfig } from '@offscreen/story-play';
import { ConfigurationError } from './config/env.errors.js';
import { readWorkerConfig } from './config/env.rules.js';
import { createStoryPlayRole } from './roles/story-play.js';
import { runTemporalWorker } from './transports/temporal.js';
import { currentUnit, type ReportUnit } from './units.js';

type RoleLog = (message: string, error?: unknown) => void;
/** What Story Play reports when an attempt ends: identities and codes only (SP-224). */
type AttemptEnded = NonNullable<StoryPlayConfig['attemptEnded']>;

/** The role's own messages that are logged as written. Any other becomes `worker diagnostic`. */
const ROLE_DIAGNOSTICS: ReadonlySet<string> = new Set([
  'database connection error',
  'redis error',
  'redis connection error',
  'agent_tracing_config_invalid',
  'agent_tracing_span_rejected',
  'agent_tracing_shutdown_failed',
  'agent_tracing_start_failed',
]);

const roles = {
  'story-play': createStoryPlayRole,
} as const;

type Environment = Record<string, string | undefined>;

/** The work of the role `env` names, composed from its settings alone. */
export const roleWork =
  (env: Environment) =>
  async (
    log: RoleLog,
    reportActivity: ReportUnit,
    attemptEnded: AttemptEnded,
  ): Promise<void> => {
    const config = readWorkerConfig(env);
    const role = await roles[config.WORKER_ROLE](
      env,
      config,
      log,
      attemptEnded,
    );
    await runTemporalWorker(config, role, undefined, reportActivity);
  };

/**
 * Resolves to whether the workload succeeded. Log records are exported, so they hold only
 * fixed text and the fields of a unit or attempt-end report: nothing from an error.
 */
export async function hostWorker(
  logger: Logger,
  work: (
    log: RoleLog,
    reportActivity: ReportUnit,
    attemptEnded: AttemptEnded,
  ) => Promise<void>,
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
        // The `activity` field is the unit kind; the source adds the rest of its identity.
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
      (report) => {
        logger[report.outcome === 'published' ? 'info' : 'warn'](
          report,
          'story attempt ended',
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

export function run(level: string, env: Environment): Promise<boolean> {
  const logger = createLogger({ serviceName: 'game-worker', level });
  return hostWorker(logger, roleWork(env));
}
