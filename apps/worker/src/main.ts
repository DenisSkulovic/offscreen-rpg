// Generic bounded Worker host: one role per process; the role's package owns the work.
import { ConfigurationError, readWorkerConfig } from './config/env.schema.js';
import { createStoryPlayRole } from './roles/story-play.js';
import { runTemporalWorker } from './transports/temporal.js';

/** Raw errors can carry connection strings or content; only their name is printed. */
const log = (message: string, error?: unknown): void =>
  console.error(error instanceof Error ? `${message}: ${error.name}` : message);

async function main(): Promise<void> {
  const config = readWorkerConfig(process.env);

  switch (config.WORKER_ROLE) {
    case 'story-play': {
      const role = await createStoryPlayRole(config, log);
      await runTemporalWorker(config, role);
      break;
    }
  }
}

main().catch((error: unknown) => {
  if (error instanceof ConfigurationError) log(error.message);
  else log('Worker stopped', error);
  process.exit(1);
});