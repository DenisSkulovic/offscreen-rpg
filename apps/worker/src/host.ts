// Runs this process's one role and records its lifecycle. Loaded after telemetry has started.
import { createLogger, type Logger } from '@offscreen/observability';
import { ConfigurationError, readWorkerConfig } from './config/env.schema.js';
import { createStoryPlayRole } from './roles/story-play.js';
import { runTemporalWorker } from './transports/temporal.js';

type RoleLog = (message: string, error?: unknown) => void;

async function runRole(log: RoleLog): Promise<void> {
  const config = readWorkerConfig(process.env);

  switch (config.WORKER_ROLE) {
    case 'story-play': {
      const role = await createStoryPlayRole(config, log);
      await runTemporalWorker(config, role);
      break;
    }
  }
}

/** Log records are exported, so they are fixed text: nothing from an error or a role. */
export async function hostWorker(
  logger: Logger,
  work: (log: RoleLog) => Promise<void>,
  shutdownTelemetry: () => Promise<void>,
  terminate = (): void => process.exit(1),
): Promise<void> {
  let failed = false;
  logger.info('worker starting');
  try {
    await work(() => logger.error('worker diagnostic'));
    logger.info('worker stopped');
  } catch (error) {
    // stderr is not exported; a configuration refusal names variables only.
    if (error instanceof ConfigurationError) console.error(error.message);
    logger.error('worker failed');
    failed = true;
  }
  await shutdownTelemetry();
  // A failed start can leave connections open that would keep the process alive.
  if (failed) terminate();
}

export function run(
  level: string,
  shutdownTelemetry: () => Promise<void>,
): Promise<void> {
  const logger = createLogger({ serviceName: 'game-worker', level });
  return hostWorker(logger, runRole, shutdownTelemetry);
}
