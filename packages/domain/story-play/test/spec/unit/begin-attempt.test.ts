// Specification: which execution runs an attempt, and that it is bound to it once (SP-50, SP-175, SP-202).
// Usage is its fake and the attempt's row is scripted; the locks are proved in step.integration.
import assert from 'node:assert/strict';
import { it } from 'node:test';
import { storedRows, type ExpectedStatement } from '@offscreen/db/testing';
import type { FakeUsage } from '@offscreen/usage/testing';
import { storyAttempt, storyStep } from '../../../src/db/tables/progression.js';
import { createAttemptEndServices } from '../../../src/story-play.module.js';
import { BeginAttemptService } from '../../../src/writing-a-passage/begin-attempt.service.js';
import { toWriterModels } from '../../../src/writing-a-passage/writer-model.rules.js';
import { configOver, routes } from './illustration-config.js';
import {
  ATTEMPT,
  NOW,
  OPERATION,
  STORY,
  USER,
  rowOf,
  serverOf,
  storyUsage,
  writes,
} from './illustration-fixtures.js';

const STEP = '00000000-0000-4000-8000-0000000000c1';
const uncalled = () => Promise.reject(new Error('no model is called here'));
const models = toWriterModels(routes, {
  scripted: { prepareWire: uncalled, invoke: uncalled },
});

interface Case {
  readonly state: string;
  readonly boundTo?: string;
  readonly startedAt?: string | null;
  readonly kind?: string;
  /** The attempt was removed after it was first read. */
  readonly removed?: boolean;
  readonly offered?: typeof models;
  readonly tell?: (usage: FakeUsage) => void;
}

/** What `run-1` finds when it begins the attempt; the row stays as the case gives it. */
function begin(given: Case | undefined) {
  const row = rowOf(storyAttempt, {
    id: ATTEMPT,
    step_id: STEP,
    story_id: STORY,
    operation_id: OPERATION,
    actor_id: USER,
    state: given?.state,
    execution_ref: given?.boundTo ?? null,
    started_at: given?.startedAt === undefined ? NOW.toISOString() : null,
    cap_microusd: 500,
  });
  const step = rowOf(storyStep, {
    id: STEP,
    story_id: STORY,
    kind: given?.kind ?? 'opening',
  });
  const prefixed = Object.fromEntries(
    Object.entries(row).map(([name, value]) => [`attempt_${name}`, value]),
  );
  const joined: ExpectedStatement = {
    statement: 'from "story_attempt" inner join "story_step"',
    values: [ATTEMPT],
    answer: given === undefined ? [] : [{ ...prefixed, ...step }],
  };
  const { db, statements } = serverOf(
    { story_attempt: given?.removed === true ? [] : [row] },
    [
      joined,
      {
        statement: 'update "story_attempt" set',
        values: ['running', 'run-1', ATTEMPT],
        answer: storedRows([row]),
        optional: true,
      },
    ],
  );
  const usage = storyUsage(
    given?.boundTo === undefined ? {} : { execution: given.boundTo },
  );
  given?.tell?.(usage);
  const { config } = configOver(db, { usage });
  const { operations, attempts } = createAttemptEndServices(config);
  const service = new BeginAttemptService(
    db,
    operations,
    attempts,
    given?.offered ?? models,
  );
  return { begun: service.begin(ATTEMPT, 'run-1'), statements, usage };
}

it('SP-50 an admitted attempt is bound to its execution, set running and answered with who it is for', async () => {
  const { begun, statements, usage } = begin({ state: 'admitted' });
  const answer = await begun;
  assert.ok(answer.kind === 'running');
  assert.deepEqual(answer.attempt, {
    attemptId: ATTEMPT,
    storyId: STORY,
    stepId: STEP,
    kind: 'opening',
    mode: 'scripted',
    actorId: USER,
    operationId: OPERATION,
    executionRef: 'run-1',
    startedAt: NOW,
    capMicrousd: answer.attempt.capMicrousd,
  });
  assert.deepEqual(usage.inputsOf('bindExecution'), [
    { operationId: OPERATION, execution: 'run-1' },
  ]);
  assert.equal(writes(statements, 'update', 'story_attempt').length, 1);
});

it('SP-175 the same execution delivered again continues, and binds and writes nothing', async () => {
  const { begun, statements, usage } = begin({
    state: 'running',
    boundTo: 'run-1',
    kind: 'choice',
  });
  const answer = await begun;
  assert.ok(answer.kind === 'running');
  assert.equal(answer.attempt.kind, 'continuation');
  assert.deepEqual(usage.inputsOf('bindExecution'), []);
  assert.equal(writes(statements, 'update', 'story_attempt').length, 0);
});

it('SP-50 an attempt in another state, of another execution or that is gone is answered as it is', async () => {
  for (const given of [
    { state: 'sealed', boundTo: 'run-1' },
    { state: 'running', boundTo: 'run-2' },
  ]) {
    const { state } = given;
    assert.deepEqual(await begin(given).begun, { kind: 'other', state });
  }
  assert.deepEqual(await begin(undefined).begun, {
    kind: 'other',
    state: 'no attempt',
  });
  const removed = begin({ state: 'admitted', removed: true });
  assert.deepEqual(await removed.begun, { kind: 'other', state: 'missing' });
});

it('SP-202 an attempt in a mode this Worker has no route for is refused before it is touched', async () => {
  const { begun, usage } = begin({ state: 'admitted', offered: {} });
  await assert.rejects(begun, /this Worker has no scripted route/);
  assert.deepEqual(usage.inputsOf('bindExecution'), []);
});

it('SP-50 an attempt that could not be bound or committed is an error, and is not run', async () => {
  const unbound = begin({
    state: 'admitted',
    tell: (usage) => {
      usage.answer('bindExecution', {
        status: 'denied',
        reason: 'not_authorized',
      });
    },
  });
  await assert.rejects(unbound.begun, /the operation was not bound: denied/);
  const busy = begin({
    state: 'admitted',
    tell: (usage) => {
      usage.answer('financeTransaction', { status: 'denied', reason: 'busy' });
    },
  });
  await assert.rejects(busy.begun, /the attempt was not begun: denied/);
  const unstarted = begin({
    state: 'running',
    boundTo: 'run-1',
    startedAt: null,
  });
  await assert.rejects(unstarted.begun, /running attempt has no start time/);
});
