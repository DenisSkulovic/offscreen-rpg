// The dependencies of the Activities for unit tests: every member is real, and what a test
// does not name fails loudly when an Activity reaches it.
import { Client, Connection } from '@temporalio/client';
import type { StepInvoker } from '@offscreen/models/execution';
import type { RunRef } from '../../src/legacy/writing/attempts/bind.js';
import type { ActivityRuntime } from '../../src/legacy/activities/runtime.js';
import type { StoryPlayActivityDeps } from '../../src/legacy/activities/create-activities.js';
import { scriptedWorld } from './scripted-world.js';

/** A database every statement of which fails: for tests whose Activity must not reach it. */
const unusedDb = scriptedWorld({
  answer: (text) => {
    throw new Error(`database not used in this test: ${text}`);
  },
}).db;

/** The Activity's runtime for `run`; `signal`, timeouts and heartbeat default to quiet values. */
export const runtimeOf = (
  run: RunRef,
  overrides: Partial<ActivityRuntime> = {},
): ActivityRuntime => ({
  run,
  signal: new AbortController().signal,
  startToCloseTimeoutMs: 120_000,
  scheduledTimestampMs: Date.now(),
  scheduleToCloseTimeoutMs: 0,
  heartbeat: () => undefined,
  ...overrides,
});

/** The Activity dependencies with `overrides`; a client that is never connected, a quiet log. */
export function depsWith(
  overrides: Partial<StoryPlayActivityDeps> = {},
): StoryPlayActivityDeps {
  return {
    client: new Client({ connection: Connection.lazy() }),
    db: unusedDb,
    taskQueue: 'unit-test',
    log: () => undefined,
    authority: {},
    invokers: {},
    ...overrides,
  };
}

const unusedMember = (name: string) => () =>
  Promise.reject(new Error(`${name} is not used in this test`));

/** A step invoker whose members fail unless the test names them. */
export const scriptedInvoker = (
  overrides: Partial<StepInvoker> = {},
): StepInvoker => ({
  prepareWire: unusedMember('prepareWire'),
  invoke: unusedMember('invoke'),
  invokeNative: unusedMember('invokeNative'),
  ...overrides,
});
