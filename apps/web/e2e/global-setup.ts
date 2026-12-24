import { writeSync } from 'node:fs';
import { join } from 'node:path';
import {
  checkNoProviderKey,
  checkPreconditions,
} from './support/preconditions';
import { clearCoverage, recordsCoverage } from './support/coverage';
import { baseEnv } from './support/producer-env';
import { run } from './support/processes';
import { startServices } from './support/services';
import { buildWorkspace, startStack } from './support/stack';
import { publishState, running } from './support/state';
import { REPO_ROOT } from './support/workspace';

/** To the terminal itself: with the window open, Playwright keeps `console` output to itself. */
const say = (line: string) => writeSync(process.stdout.fd, `${line}\n`);

/** Everything a run needs, so that `pnpm test:e2e` and the window need no preparation. */
export default async function globalSetup(): Promise<void> {
  checkNoProviderKey(process.env);
  say(
    'Starting the database, the services and the application. The tests appear when they are up, in about half a minute; longer when something must be built.',
  );
  if (recordsCoverage) {
    clearCoverage();
  }
  const services = await startServices(REPO_ROOT);
  try {
    await buildWorkspace();
    // Does nothing when the pinned browser is there.
    await run({
      command: 'pnpm',
      args: ['exec', 'playwright', 'install', 'chromium'],
      cwd: join(REPO_ROOT, 'apps/web'),
      env: baseEnv(),
    });
    running.stack = await startStack(checkPreconditions(services.env));
  } catch (error) {
    // The window stays open after a failed start and may try again.
    services.stop();
    throw error;
  }
  running.services = services;
  publishState(running.stack);
  say(`The application is up at ${running.stack.origin}`);
}
