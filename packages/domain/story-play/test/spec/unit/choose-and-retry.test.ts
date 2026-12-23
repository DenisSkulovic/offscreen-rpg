// Specification: what a choice and a retry answer, and that only a new attempt is launched (SP-21 to
// SP-23, SP-33, SP-40, SP-41, SP-50). The queries, locks and writes are proved in
// continuing.integration and retrying.integration.
import assert from 'node:assert/strict';
import { it } from 'node:test';
import { scriptedDatabase } from '@offscreen/db/testing';
import type { NewAttempt } from '../../../src/admitting-an-attempt/attempt-admission.service.js';
import { ChooseOptionService } from '../../../src/choosing-an-option/choose-option.service.js';
import {
  ContinuationStepService,
  type ContinuationStep,
} from '../../../src/choosing-an-option/continuation-step.service.js';
import {
  NextAttemptService,
  type NextAttempt,
} from '../../../src/retrying-a-step/next-attempt.service.js';
import { RetryStepService } from '../../../src/retrying-a-step/retry-step.service.js';
import { SpendingService } from '../../../src/spending/spending.service.js';
import { Refused } from '../../../src/story-play.errors.js';
import { configOver } from './illustration-config.js';
import { ATTEMPT, NOW, STORY, USER } from './illustration-fixtures.js';

const STEP = '00000000-0000-4000-8000-0000000000c1';
const actor = { userId: USER };
const choice = { storyId: STORY, passage: 3, option: 1, maximum: '500' };
const failed = { storyId: STORY, attemptId: ATTEMPT, maximum: '500' };

/** A command's surroundings: its spending, whether the story may be played, and what it launches. */
function commandAround(mayPlay: boolean) {
  const { config } = configOver(scriptedDatabase().db);
  const done: string[] = [];
  return {
    done,
    spending: new SpendingService(config.db, config.usage),
    access: {
      lockForPlay: () => {
        done.push('locked');
        return mayPlay
          ? Promise.resolve()
          : Promise.reject(new Refused({ refused: 'not_found' }));
      },
    },
    launcher: {
      launch: (storyId: string, attemptId: string) => {
        done.push(`launched ${storyId} ${attemptId}`);
        return Promise.resolve();
      },
    },
  };
}

async function choose(
  request: unknown,
  step: ContinuationStep,
  mayPlay = true,
) {
  const { done, spending, access, launcher } = commandAround(mayPlay);
  const continueFrom = () => {
    done.push('continued');
    return Promise.resolve(step);
  };
  const service = new ChooseOptionService(
    spending,
    access,
    { continueFrom },
    launcher,
  );
  return { answer: await service.choose(actor, request), done };
}

async function retry(request: unknown, next: NextAttempt, mayPlay = true) {
  const { done, spending, access, launcher } = commandAround(mayPlay);
  const admitAfter = () => {
    done.push('admitted');
    return Promise.resolve(next);
  };
  const service = new RetryStepService(
    spending,
    access,
    { admitAfter },
    launcher,
  );
  return { answer: await service.retry(actor, request), done };
}

it('SP-22 SP-33 SP-50 a new choice locks the story, opens a step and launches its attempt; the same choice again launches nothing', async () => {
  const opened = await choose(choice, { stepId: STEP, newAttemptId: ATTEMPT });
  assert.deepEqual(opened.answer, { stepId: STEP, replayed: false });
  assert.deepEqual(opened.done, [
    'locked',
    'continued',
    `launched ${STORY} ${ATTEMPT}`,
  ]);
  const again = await choose(choice, { stepId: STEP });
  assert.deepEqual(again.answer, { stepId: STEP, replayed: true });
  assert.deepEqual(again.done, ['locked', 'continued']);
});

it('SP-41 SP-33 SP-50 a retry locks the story and launches its new attempt; the same retry again launches nothing', async () => {
  const next = { attemptId: 'next', replayed: false };
  const admitted = await retry(failed, next);
  assert.deepEqual(admitted.answer, next);
  assert.deepEqual(admitted.done, [
    'locked',
    'admitted',
    `launched ${STORY} next`,
  ]);
  const again = await retry(failed, { ...next, replayed: true });
  assert.deepEqual(again.answer, { ...next, replayed: true });
  assert.deepEqual(again.done, ['locked', 'admitted']);
});

it('SP-39 SP-99 a malformed choice or retry touches nothing, and one for a story that may not be played gets no further than the lock', async () => {
  const next = { attemptId: 'next', replayed: false };
  for (const command of [
    (request: unknown) => choose(request, { stepId: STEP }),
    (request: unknown) => retry(request, next),
  ]) {
    const malformed = await command({});
    assert.deepEqual(malformed.answer, { refused: 'invalid_input' });
    assert.deepEqual(malformed.done, []);
  }
  const hiddenChoice = await choose(choice, { stepId: STEP }, false);
  assert.deepEqual(hiddenChoice.answer, { refused: 'not_found' });
  assert.deepEqual(hiddenChoice.done, ['locked']);
  const hiddenRetry = await retry(failed, next, false);
  assert.deepEqual(hiddenRetry.answer, { refused: 'not_found' });
  assert.deepEqual(hiddenRetry.done, ['locked']);
});

/** An admission that always succeeds, and what it was asked, in order. */
function admission() {
  const asked: unknown[] = [];
  return {
    asked,
    requireAdmissible: (request: unknown) => {
      asked.push(request);
    },
    admit: (_funding: unknown, _actor: unknown, attempt: NewAttempt) => {
      asked.push(attempt);
      return Promise.resolve('next');
    },
  };
}
const settings = { readMode: () => Promise.resolve('scripted' as const) };

/** Runs `work` in a transaction that may spend; a refusal it throws is the answer. */
const funded = <T>(
  work: Parameters<typeof SpendingService.prototype.inTransaction<T>>[0],
) => commandAround(true).spending.inTransaction(work);

it('SP-22 SP-23 a choice made before is answered with its step, and one that may not be made is refused, each before anything is admitted', async () => {
  const attempts = admission();
  const made = { ...choice, stepId: STEP, actorId: USER, createdAt: '' };
  const continuations = (latest: number) =>
    new ContinuationStepService(
      {
        find: () => Promise.resolve(latest === 3 ? made : undefined),
        findLatestPassage: () =>
          Promise.resolve({ number: latest, options: [] }),
        save: () => assert.fail('nothing is saved'),
      },
      settings,
      attempts,
      { readForAdmission: () => assert.fail('nothing is captured') },
    );
  assert.deepEqual(
    await funded((funding) =>
      continuations(3).continueFrom(funding, actor, choice),
    ),
    { stepId: STEP },
  );
  assert.deepEqual(
    await funded((funding) =>
      continuations(4).continueFrom(funding, actor, choice),
    ),
    { refused: 'out_of_date' },
  );
  assert.deepEqual(attempts.asked, []);
});

it('SP-40 SP-41 SP-44 a failed attempt gets one successor in its own step; one still at work or of another story gets none', async () => {
  const attempt = (state: string) => ({
    attempt: {
      id: ATTEMPT,
      storyId: STORY,
      stepId: STEP,
      number: 2,
      state,
      actorId: USER,
      operationId: 'operation',
      executionRef: null,
      capMicrousd: 500,
      startDeadline: NOW.toISOString(),
      startedAt: null,
      cancelRequestedAt: null,
      failureReason: null,
      proposal: null,
      recoveryExaminedAt: NOW.toISOString(),
      createdAt: NOW.toISOString(),
      updatedAt: NOW.toISOString(),
    },
    step: {
      id: STEP,
      storyId: STORY,
      base: 0,
      kind: 'opening',
      configurationRevision: 1,
      capture: {},
      publishedPassage: null,
      createdAt: NOW.toISOString(),
    },
  });
  const after = async (state?: string, next?: { id: string }) => {
    const attempts = admission();
    const service = new NextAttemptService(
      {
        find: () =>
          Promise.resolve(state === undefined ? undefined : attempt(state)),
        findNumbered: (_tx, _stepId, number) => {
          assert.equal(number, 3);
          return Promise.resolve(next);
        },
      },
      settings,
      attempts,
    );
    const answer = await funded((funding) =>
      service.admitAfter(funding, actor, failed),
    );
    return { answer, asked: attempts.asked };
  };

  const admitted = await after('failed');
  assert.deepEqual(admitted.answer, { attemptId: 'next', replayed: false });
  const step = { kind: 'opening', mode: 'scripted' };
  assert.deepEqual(admitted.asked, [
    { ...step, maximum: '500' },
    { ...step, storyId: STORY, stepId: STEP, number: 3 },
  ]);
  const cases = [
    [await after('failed', { id: 'n' }), { attemptId: 'n', replayed: true }],
    [await after('running'), { refused: 'not_retryable' }],
    [await after(), { refused: 'not_found' }],
  ] as const;
  for (const [{ answer, asked }, expected] of cases) {
    assert.deepEqual(answer, expected);
    assert.deepEqual(asked, []);
  }
});
