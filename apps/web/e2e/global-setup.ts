import { checkPreconditions } from './support/preconditions';
import { startStack } from './support/stack';
import { publishState, running } from './support/state';
import { REPO_ROOT } from './support/workspace';

export default async function globalSetup(): Promise<void> {
  // Throws NOT RUN, and exits non-zero, before anything is built or started.
  const preconditions = checkPreconditions(process.env, REPO_ROOT);
  running.stack = await startStack(preconditions);
  publishState(running.stack);
}
