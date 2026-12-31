// Specification: what opening a step and admitting its attempt ask and answer (SP-21 to SP-23, SP-31,
// SP-36, SP-40, SP-41, SP-44, SP-120, SP-122, SP-142, SP-200, SP-202). The queries, locks and
// writes are proved in the integration suites.
import assert from 'node:assert/strict';
import { it } from 'vitest';
import { scriptedDatabase } from '@offscreen/db/testing';
import type { FakeUsage } from '@offscreen/usage/testing';
import type { StepAdmissionRepository } from './step-admission.repository.js';
import { derivePolicy, toUsageAllocation } from './step-admission.rules.js';
import { StepAdmissionService } from './step-admission.service.js';
import { Refused } from '../../story/story-play.errors.js';
import type { spendingOver } from '../../../test/fixtures/illustration-config.js';
import { routes } from '../../../test/fixtures/illustration-config.js';
import {
  ATTEMPT,
  NOW,
  OPERATION,
  STORY,
  USER,
  serverOf,
  storyUsage,
  writes,
} from '../../../test/fixtures/illustration-fixtures.js';
import { admissionOver as admissionOf } from '../../../test/fixtures/admission-over.js';

/** Admission of the service this spec is about. */
const admissionOver = (
  db: Parameters<typeof admissionOf>[0],
  options?: Parameters<typeof admissionOf>[1],
) => admissionOf(db, options, StepAdmissionService);

const STEP = '00000000-0000-4000-8000-0000000000c1';

const actor = { userId: USER };

type Retried = NonNullable<
  Awaited<ReturnType<StepAdmissionRepository['findRetried']>>
>;

/** A retried attempt in its step, as it was stored. */
const retried = (state: string, number: number, kind: string): Retried => ({
  attempt: {
    id: ATTEMPT,
    storyId: STORY,
    stepId: STEP,
    number,
    state,
    actorId: USER,
    operationId: OPERATION,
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
    kind,
    configurationRevision: 1,
    capture: {},
    publishedPassage: null,
    setupNumber: null,
    createdAt: NOW.toISOString(),
  },
});

/** The refusal admitting a step meets when Usage answers as told; nothing is recorded. */
async function refusalWhen(tell: (usage: FakeUsage) => void, offered = routes) {
  const usage = storyUsage();
  tell(usage);
  const { db, statements } = serverOf({});
  const { steps, config } = admissionOver(db, {
    usage,
    routes: offered,
    offer: { modes: ['scripted'] },
    mode: 'scripted',
    records: {
      findRetried: () => Promise.resolve(retried('failed', 1, 'continuation')),
      findNumbered: () => Promise.resolve(undefined),
    },
  });
  const refused: unknown = await config.usage.finance
    .financeTransaction(db, (tx, financeLock) =>
      steps.retry({ tx, financeLock }, actor, {
        storyId: STORY,
        attemptId: ATTEMPT,
      }),
    )
    .then(
      () => undefined,
      (error: unknown) => error,
    );
  assert.equal(writes(statements, 'insert into', 'story_attempt').length, 0);
  return refused;
}

it('SP-31 SP-463 the operation of each kind of step is capped by the policy and counted as a step', async () => {
  const steps = (['setup', 'opening', 'continuation'] as const).flatMap(
    (kind) => (['scripted', 'live'] as const).map((mode) => ({ kind, mode })),
  );
  assert.ok(routes.scripted);
  const scripted = {
    ...routes.scripted,
    capMicrousd: { setup: '900', opening: '700', continuation: '500' },
  };
  const live = {
    ...scripted,
    providerId: 'openrouter',
    supplier: 'openrouter',
    capMicrousd: { setup: '4000', opening: '3000', continuation: '2000' },
  };
  for (const { kind, mode } of steps) {
    const usage = storyUsage();
    const { db } = scriptedDatabase([
      { statement: 'insert into "agent_turn"', values: [STORY] },
      { statement: 'insert into "story_attempt"', values: [STORY, USER] },
    ]);
    const offered: typeof routes = { scripted, live };
    const policy = derivePolicy(offered)[kind][mode];
    const { steps, spending } = admissionOver(db, {
      usage,
      routes: offered,
      mode,
      records: {
        saveSetting: () => Promise.resolve(),
        saveSetupStep: () => Promise.resolve(),
        saveOpeningStep: () => Promise.resolve(),
        findChoice: () => Promise.resolve(undefined),
        findLatestPassage: () =>
          Promise.resolve({ number: 3, options: [{}, {}] }),
        saveChoice: () => Promise.resolve(),
      },
    });
    await spending.inTransaction(async (funding) => {
      if (kind === 'setup') {
        await steps.openFirst(funding, actor, {
          storyId: STORY,
          mode,
          inspect: false,
        });
      } else if (kind === 'opening') {
        await steps.openAfterSetup(funding, actor, { storyId: STORY });
      } else {
        await steps.continueFrom(funding, actor, {
          storyId: STORY,
          passage: 3,
          option: 1,
        });
      }
      return 'admitted';
    });
    const [opened] = usage.inputsOf('openOperation');
    assert.ok(opened);
    assert.deepEqual(
      opened.allocations.map(({ maxMicrousd }) => maxMicrousd),
      [BigInt(policy.cap)],
    );
    assert.equal(opened.maxAttempts, policy.steps);
    assert.equal(opened.actorId, USER);
    assert.equal(opened.purpose, 'story-step');
  }
});

it('SP-358 SP-15 a start’s step is setup 1, and no opening step is saved', async () => {
  const saved: unknown[] = [];
  const { db } = scriptedDatabase();
  const { steps, spending } = admissionOver(db, {
    turns: { open: () => Promise.resolve() },
    records: {
      saveSetting: () => Promise.resolve(),
      saveSetupStep: (_tx, { storyId, number }) => {
        saved.push({ storyId, number });
        return Promise.resolve();
      },
      saveAttempt: () => Promise.resolve(),
    },
  });
  await spending.inTransaction(async (funding) => {
    await steps.openFirst(funding, actor, {
      storyId: STORY,
      mode: 'scripted',
      inspect: false,
    });
    return 'admitted';
  });
  assert.deepEqual(saved, [{ storyId: STORY, number: 1 }]);
});

it('SP-31 SP-110 an attempt must start within its policy’s deadline, its operation lasts that long again, and the attempt holds the cap', async () => {
  const saved: unknown[] = [];
  const usage = storyUsage();
  const { db } = scriptedDatabase();
  const { steps, spending, config } = admissionOver(db, {
    usage,
    turns: { open: () => Promise.resolve() },
    records: {
      saveSetting: () => Promise.resolve(),
      saveSetupStep: () => Promise.resolve(),
      saveAttempt: (_tx, { startDeadline, capMicrousd }) => {
        saved.push({ startDeadline, capMicrousd });
        return Promise.resolve();
      },
    },
  });
  const { deadlineMs, cap } = config.policy.setup.scripted;
  await spending.inTransaction(async (funding) => {
    await steps.openFirst(funding, actor, {
      storyId: STORY,
      mode: 'scripted',
      inspect: false,
    });
    return 'admitted';
  });
  const at = (times: number) =>
    new Date(NOW.getTime() + times * deadlineMs).toISOString();
  assert.equal(usage.inputsOf('openOperation')[0]?.deadline, at(2));
  assert.deepEqual(saved, [{ startDeadline: at(1), capMicrousd: Number(cap) }]);
});

const refusedWith = <R extends string>(code: R) =>
  ({ kind: 'refused', code }) as const;

it('SP-36: a payer Usage does not know is writing_unavailable', async () => {
  const refused = await refusalWhen((usage) => {
    usage.answer('lockPayer', refusedWith('payer_missing'));
  });
  assert.match(JSON.stringify(refused), /writing_unavailable/);
});

it('SP-36: without a payer the answer is writing_unavailable, also where no writer route is configured', async () => {
  const refused = await refusalWhen((usage) => {
    usage.answer('lockPayer', refusedWith('payer_missing'));
  }, {});
  assert.deepEqual(refused, new Refused({ refused: 'writing_unavailable' }));
});

it('SP-36: a freeze is writing_paused, an allowance used up says so, and a platform limit is writing_unavailable', async () => {
  for (const [reason, code] of [
    ['frozen', /writing_paused/],
    ['account_limit_exceeded', /allowance_used_up/],
    ['platform_limit_exceeded', /writing_unavailable/],
    ['payer_missing', /writing_unavailable/],
  ] as const) {
    const refused = await refusalWhen((usage) => {
      usage.answer('openOperation', refusedWith(reason));
    });
    assert.match(JSON.stringify(refused), code);
  }
});

it('SP-36: any other answer of Usage is a defect, never a refusal to the participant', async () => {
  const cases = [
    await refusalWhen((usage) => {
      usage.answer('lockPayer', refusedWith('invalid_input'));
    }),
    await refusalWhen((usage) => {
      usage.answer('openOperation', refusedWith('invalid_input'));
    }),
    await refusalWhen((usage) => {
      usage.answer('openOperation', {
        kind: 'existing',
        operationId: OPERATION,
      });
    }),
  ];
  for (const error of cases) {
    assert.ok(error instanceof Error);
    assert.match(error.message, /^(Usage refused|unexpected operation)/);
  }
});

/** The scripted start offer over a Usage told what to answer, with what was asked of it. */
async function offerWhen(tell: (usage: FakeUsage) => void = () => undefined) {
  const usage = storyUsage();
  tell(usage);
  const { steps, settings } = admissionOver(scriptedDatabase().db, {
    usage,
    offer: { modes: ['scripted'] },
  });
  return {
    answer: await steps.readStartOffer(actor, 'scripted'),
    usage,
    settings,
  };
}

it('SP-200 SP-98 a mode that is not offered is refused without the database', async () => {
  const { steps } = admissionOver(scriptedDatabase([]).db, {
    offer: { modes: ['scripted'] },
  });
  assert.deepEqual(await steps.readStartOffer(actor, 'live'), {
    refused: 'mode_unavailable',
  });
  assert.deepEqual(await steps.readStartOffer(actor, 'slow'), {
    refused: 'invalid_request',
  });
});

it('SP-404 SP-98 an offered mode asks Usage about what a setup sets aside, in no transaction, and opens nothing', async () => {
  const { answer, usage, settings } = await offerWhen();
  assert.deepEqual(answer, {});
  assert.deepEqual(
    usage.calls.map(({ name }) => name),
    ['checkHeadroom'],
  );
  assert.deepEqual(usage.inputsOf('checkHeadroom'), [
    {
      userId: USER,
      mode: 'scripted',
      allocations: [
        toUsageAllocation(
          settings.routes,
          'scripted',
          BigInt(settings.policy.setup.scripted.cap),
        ),
      ],
    },
  ]);
});

it('SP-403 SP-36 the offer is refused in the words a start would be refused in', async () => {
  const headroom =
    (code: 'account_limit_exceeded' | 'platform_limit_exceeded') =>
    (usage: FakeUsage) => {
      usage.answer('checkHeadroom', refusedWith(code));
    };
  for (const [tell, refused] of [
    [
      (usage: FakeUsage) => {
        usage.setFrozen(true);
      },
      'writing_paused',
    ],
    [headroom('account_limit_exceeded'), 'allowance_used_up'],
    [headroom('platform_limit_exceeded'), 'writing_unavailable'],
    [
      (usage: FakeUsage) => {
        usage.answer('checkHeadroom', refusedWith('payer_missing'));
      },
      'writing_unavailable',
    ],
  ] as const) {
    assert.deepEqual((await offerWhen(tell)).answer, { refused });
  }
});

/** Runs `work` in a transaction that may spend; a refusal it throws is the answer. */
async function funded<T>(
  records: Partial<StepAdmissionRepository>,
  work: (
    steps: StepAdmissionService,
    funding: Parameters<
      Parameters<ReturnType<typeof spendingOver>['inTransaction']>[0]
    >[0],
  ) => Promise<T>,
  hidden = false,
) {
  const admitted: unknown[] = [];
  const { steps, spending, done } = admissionOver(scriptedDatabase().db, {
    hidden,
    mode: 'scripted',
    turns: { open: () => Promise.resolve() },
    records: {
      saveChoice: () => Promise.resolve(),
      saveAttempt: (_tx, attempt) => {
        admitted.push([attempt.stepId, attempt.number]);
        return Promise.resolve();
      },
      ...records,
    },
  });
  const answer = await spending.inTransaction(
    async (funding) => await work(steps, funding),
  );
  return { answer, admitted, done };
}

const choice = { storyId: STORY, passage: 3, option: 1 };

it('SP-364 SP-31 the next setup step has the number after the latest and its first attempt', async () => {
  const saved: unknown[] = [];
  const { answer, admitted, done } = await funded(
    {
      findLatestSetupNumber: () => Promise.resolve(2),
      saveSetupStep: (_tx, { number }) => {
        saved.push(number);
        return Promise.resolve();
      },
    },
    (steps, funding) => steps.openSetup(funding, actor, { storyId: STORY }),
  );
  assert.deepEqual(saved, [3]);
  assert.ok(!('refused' in answer));
  assert.deepEqual(admitted, [[answer.stepId, 1]]);
  assert.deepEqual(done, ['locked']);
});

const failed = { storyId: STORY, attemptId: ATTEMPT };

it('SP-273 SP-23 SP-33 a choice made before is answered with its step, and one that may not be made is refused, each before anything is admitted', async () => {
  const made = { ...choice, stepId: STEP, actorId: USER, createdAt: '' };
  const choose = (latest: number) =>
    funded(
      {
        findChoice: () => Promise.resolve(latest === 3 ? made : undefined),
        findLatestPassage: () =>
          Promise.resolve({ number: latest, options: [] }),
        saveChoice: () => assert.fail('nothing is saved'),
      },
      (steps, funding) => steps.continueFrom(funding, actor, choice),
    );
  const again = await choose(3);
  assert.deepEqual(again.answer, { stepId: STEP });
  assert.deepEqual(again.done, ['locked']);
  const stale = await choose(4);
  assert.deepEqual(stale.answer, { refused: 'out_of_date' });
  assert.deepEqual([...again.admitted, ...stale.admitted], []);
});

it('SP-40 SP-41 SP-44 a failed attempt gets one successor in its own step; one still at work or of another story gets none', async () => {
  const after = (state?: string, next?: { id: string }) =>
    funded(
      {
        findRetried: () =>
          Promise.resolve(
            state === undefined ? undefined : retried(state, 2, 'opening'),
          ),
        findNumbered: (_tx, _stepId, number) => {
          assert.equal(number, 3);
          return Promise.resolve(next);
        },
      },
      (steps, funding) => steps.retry(funding, actor, failed),
    );

  const admitted = await after('failed');
  assert.ok('replayed' in admitted.answer && !admitted.answer.replayed);
  assert.deepEqual(admitted.admitted, [[STEP, 3]]);
  const cases = [
    [await after('failed', { id: 'n' }), { attemptId: 'n', replayed: true }],
    [await after('running'), { refused: 'not_retryable' }],
    [await after(), { refused: 'not_found' }],
  ] as const;
  for (const [{ answer, admitted: none }, expected] of cases) {
    assert.deepEqual(answer, expected);
    assert.deepEqual(none, []);
  }
});

it('SP-99 a choice or a retry for a story that may not be played gets no further than the lock', async () => {
  for (const work of [
    (steps: StepAdmissionService, funding: Funding) =>
      steps.continueFrom(funding, actor, choice),
    (steps: StepAdmissionService, funding: Funding) =>
      steps.retry(funding, actor, failed),
  ]) {
    const hidden = await funded<unknown>({}, work, true);
    assert.deepEqual(hidden.answer, { refused: 'not_found' });
    assert.deepEqual(hidden.done, ['locked']);
  }
});

type Funding = Parameters<Parameters<typeof funded>[1]>[1];

it.fails(
  'SP-460: an account with three steps running is told steps_running',
  async () => {
    const refused = await refusalWhen((usage) => {
      usage.answer(
        'openOperation',
        // @ts-expect-error Usage does not name this refusal yet (USG-287).
        { kind: 'refused', code: 'too_many_open' },
      );
    });
    assert.match(JSON.stringify(refused), /steps_running/);
  },
);
