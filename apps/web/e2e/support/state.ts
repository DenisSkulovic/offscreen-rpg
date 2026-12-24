// What the global setup hands to Playwright worker processes: a private file named by one variable.
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { z } from 'zod';
import type { TestServices } from './services';
import type { Stack } from './stack';

const VARIABLE = 'OFFSCREEN_E2E_STATE';

export type StackState = Pick<
  Stack,
  | 'origin'
  | 'stripeOrigin'
  | 'fixtureDatabaseUrl'
  | 'authSecret'
  | 'egressLog'
  | 'funding'
>;

const stackState: z.ZodType<StackState> = z.object({
  origin: z.string(),
  stripeOrigin: z.string(),
  fixtureDatabaseUrl: z.string(),
  authSecret: z.string(),
  egressLog: z.string(),
  funding: z.object({ migratorUrl: z.string() }),
});

export function publishState(stack: Stack): void {
  const state: StackState = {
    origin: stack.origin,
    stripeOrigin: stack.stripeOrigin,
    fixtureDatabaseUrl: stack.fixtureDatabaseUrl,
    authSecret: stack.authSecret,
    egressLog: stack.egressLog,
    funding: stack.funding,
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

/** The runner process's own services and stack, held for the teardown. */
export const running: { services?: TestServices; stack?: Stack } = {};
