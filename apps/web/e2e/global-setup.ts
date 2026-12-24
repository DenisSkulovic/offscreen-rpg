import { checkPreconditions } from './support/preconditions';
import { startStack } from './support/stack';
import { publishState, running } from './support/state';

export default async function globalSetup(): Promise<void> {
  // Throws NOT RUN, and exits non-zero, before anything is built or started.
  const preconditions = checkPreconditions(process.env);
  running.stack = await startStack(preconditions);
  publishState(running.stack);
}
