// What the global setup hands to Playwright worker processes: a private file named by one variable.
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { z } from 'zod';
import type { Stack } from './stack';

const VARIABLE = 'OFFSCREEN_E2E_STATE';

export type StackState = Pick<
  Stack,
  | 'profile'
  | 'inspectors'
  | 'origin'
  | 'apiOrigin'
  | 'fixtureDatabaseUrl'
  | 'authSecret'
  | 'egressLog'
  | 'modelLog'
  | 'funding'
  | 'apiEnv'
>;

const user = z.object({ userId: z.string(), name: z.string() });
const stackState: z.ZodType<StackState> = z.object({
  profile: z.enum(['ordinary', 'workbench']),
  inspectors: z.array(user),
  origin: z.string(),
  apiOrigin: z.string(),
  fixtureDatabaseUrl: z.string(),
  authSecret: z.string(),
  egressLog: z.string(),
  modelLog: z.string(),
  funding: z.object({ migratorUrl: z.string() }),
  apiEnv: z.record(z.string(), z.string()),
});

export function publishState(stack: Stack): void {
  const state: StackState = {
    profile: stack.profile,
    inspectors: stack.inspectors,
    origin: stack.origin,
    apiOrigin: stack.apiOrigin,
    fixtureDatabaseUrl: stack.fixtureDatabaseUrl,
    authSecret: stack.authSecret,
    egressLog: stack.egressLog,
    modelLog: stack.modelLog,
    funding: stack.funding,
    apiEnv: stack.apiEnv,
  };
  const path = join(stack.workDir, 'state.json');
  writeFileSync(path, JSON.stringify(state), { mode: 0o600 });
  process.env[VARIABLE] = path;
}

export function readState(): StackState {
  const path = process.env[VARIABLE];
  if (!path) {
    throw new Error('NOT RUN: the global setup did not start a stack');
  }
  return stackState.parse(JSON.parse(readFileSync(path, 'utf8')));
}

/** The runner-process stack, held for the teardown. */
export const running: { stack?: Stack } = {};
