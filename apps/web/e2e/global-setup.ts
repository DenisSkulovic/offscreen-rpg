import { checkPreconditions } from './support/preconditions';
import { startStack } from './support/stack';
import { publishState, running } from './support/state';
import { readStackProfile } from './support/workbench-profile';

export default async function globalSetup(): Promise<void> {
  const profile = readStackProfile(process.env.OFFSCREEN_E2E_PROFILE);
  // Throws NOT RUN, and exits non-zero, before anything is built or started.
  const preconditions = checkPreconditions(process.env);
  running.stack = await startStack(preconditions, { profile });
  publishState(running.stack);
}
