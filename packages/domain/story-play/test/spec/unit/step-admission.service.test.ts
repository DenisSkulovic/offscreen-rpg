// Specification: what opening a step and admitting its attempt ask and answer (SP-21 to SP-23, SP-31,
// SP-32, SP-36, SP-40, SP-41, SP-44, SP-120, SP-122, SP-142, SP-200, SP-202). The queries, locks and
// writes are proved in the integration suites.
import assert from 'node:assert/strict';
import { it } from 'node:test';
import {
  scriptedDatabase,
  type ExpectedStatement,
  type ScriptedAnswer,
} from '@offscreen/db/testing';
import type { Db } from '@offscreen/db';
import type { StoryServices } from '@offscreen/stories';
import type { FakeUsage } from '@offscreen/usage/testing';
import { StepAdmissionRepository } from '../../../src/steps/admission/step-admission.repository.js';
import {
  admissionRefusal,
  deriveModes,
  derivePolicy,
  inspectionRefusal,
  modeRefusal,
  toUsageAllocation,
  type AdmissionSettings,
} from '../../../src/steps/admission/step-admission.rules.js';
import { StepAdmissionService } from '../../../src/steps/admission/step-admission.service.js';
import { Refused } from '../../../src/story/story-play.errors.js';
import { configOver, routes, spendingOver } from './illustration-config.js';
import {
  ATTEMPT,
  NOW,
  OPERATION,
  STORY,
  USER,
  serverOf,
  storyUsage,
  writes,
} from './illustration-fixtures.js';

const STEP = '00000000-0000-4000-8000-0000000000c1';
const actor = { userId: USER };
const step = { kind: 'continuation', mode: 'scripted' } as const;

type Capture = Awaited<
  ReturnType<StoryServices['captures']['readForAdmission']>
>;

const captureAnswer = (): Promise<Capture> =>
  Promise.resolve({
    storyId: STORY,
    libraryId: STORY,
    configurationRevision: 1,
    direction: 'A lamp',
    storytellerPrompt: null,
    profile: {
      profileId: STORY,
      revisionId: STORY,
      revision: 1,
      skillVersionIds: [],
    },
    references: [],
  });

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
    createdAt: NOW.toISOString(),
  },
});

/** Admission over a real Spending, with the story lock granted and the capture given. */
function admissionOver(
  db: Db,
  options: Parameters<typeof configOver>[1] & {
    records?: Partial<StepAdmissionRepository>;
    offer?: Partial<AdmissionSettings>;
    hidden?: boolean;
  } = {},
) {
  const { config } = configOver(db, options);
  const spending = spendingOver(config);
  const done: string[] = [];
  const settings: AdmissionSettings = {
    policy: config.policy,
    routes: config.routes,
    modes: config.modes,
    deployment: config.deployment,
    ...options.offer,
  };
  const steps = new StepAdmissionService(
    {
      lockStory: () => Promise.resolve(undefined),
      lockForPlay: () => {
        done.push('locked');
        return options.hidden
          ? Promise.reject(new Refused({ refused: 'not_found' }))
          : Promise.resolve();
      },
    },
    Object.assign(new StepAdmissionRepository(() => NOW), options.records),
    { readForAdmission: () => captureAnswer() },
    spending,
    settings,
  );
  return { steps, spending, config, done, settings };
}

/** The refusal admitting a step meets when Usage answers as told; nothing is recorded. */
async function refusalWhen(tell: (usage: FakeUsage) => void, offered = routes) {
  const usage = storyUsage();
  tell(usage);
  const { db, statements } = serverOf({});
  const { steps, config } = admissionOver(db, {
    usage,
    routes: offered,
    offer: { modes: ['scripted'] },
    records: {
      findRetried: () => Promise.resolve(retried('failed', 1, 'continuation')),
      findNumbered: () => Promise.resolve(undefined),
      readMode: () => Promise.resolve('scripted'),
    },
  });
  const maximum = config.policy.continuation.scripted.cap;
  const refused: unknown = await config.usage.finance
    .financeTransaction(db, (tx, financeLock) =>
      steps.retry({ tx, financeLock }, actor, {
        storyId: STORY,
        attemptId: ATTEMPT,
        maximum,
      }),
    )
    .then(
      () => undefined,
      (error: unknown) => error,
    );
  assert.equal(writes(statements, 'insert into', 'story_attempt').length, 0);
  return refused;
}

it('SP-31 SP-32 the operation of each kind of step is capped by the policy, whatever larger maximum is echoed', async () => {
  const steps = (['opening', 'continuation'] as const).flatMap((kind) =>
    (['scripted', 'live'] as const).map((mode) => ({ kind, mode })),
  );
  const { scripted } = routes;
  assert.ok(scripted);
  const live = {
    ...scripted,
    providerId: 'openrouter',
    supplier: 'openrouter',
    capMicrousd: { opening: '3000', continuation: '2000' },
  };
  for (const { kind, mode } of steps) {
    const usage = storyUsage();
    const { db } = scriptedDatabase([
      { statement: 'insert into "story_attempt"', values: [STORY, USER] },
    ]);
    const offered: typeof routes = { scripted, live };
    const policy = derivePolicy(offered)[kind][mode];
    const maximum = String(BigInt(policy.cap) + 1_000_000n);
    const { steps, spending } = admissionOver(db, {
      usage,
      routes: offered,
      records: {
        saveSetting: () => Promise.resolve(),
        saveOpeningStep: () => Promise.resolve(),
        findChoice: () => Promise.resolve(undefined),
        findLatestPassage: () =>
          Promise.resolve({ number: 3, options: [{}, {}] }),
        readMode: () => Promise.resolve(mode),
        saveChoice: () => Promise.resolve(),
      },
    });
    await spending.inTransaction(async (funding) => {
      if (kind === 'opening') {
        await steps.openFirst(funding, actor, {
          storyId: STORY,
          mode,
          inspect: false,
          maximum,
        });
      } else {
        await steps.continueFrom(funding, actor, {
          storyId: STORY,
          passage: 3,
          option: 1,
          maximum,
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
  }
});

const denied = <R extends string>(reason: R) =>
  ({ status: 'denied', reason }) as const;

it('SP-36: a payer Usage does not know is writing_unavailable', async () => {
  const refused = await refusalWhen((usage) => {
    usage.answer('lockPayer', denied('payer_missing'));
  });
  assert.match(JSON.stringify(refused), /writing_unavailable/);
});

it('SP-36: without a payer the answer is writing_unavailable, also where no writer route is configured', async () => {
  const refused = await refusalWhen((usage) => {
    usage.answer('lockPayer', denied('payer_missing'));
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
      usage.answer('openOperation', denied(reason));
    });
    assert.match(JSON.stringify(refused), code);
  }
});

it('SP-36: any other answer of Usage is a defect, never a refusal to the participant', async () => {
  const cases = [
    await refusalWhen((usage) => {
      usage.answer('lockPayer', denied('invalid_input'));
    }),
    await refusalWhen((usage) => {
      usage.answer('openOperation', denied('invalid_input'));
    }),
    await refusalWhen((usage) => {
      usage.answer('openOperation', {
        status: 'existing',
        operationId: OPERATION,
      });
    }),
  ];
  for (const error of cases) {
    assert.ok(error instanceof Error);
    assert.match(error.message, /^(Usage refused|unexpected operation)/);
  }
});

it('SP-142 a start asking for inspection is refused outside development', () => {
  const refused = { refused: 'inspection_unavailable' };
  assert.deepEqual(inspectionRefusal({ deployment: 'release' }, true), refused);
  assert.equal(
    inspectionRefusal({ deployment: 'development' }, true),
    undefined,
  );
  assert.equal(inspectionRefusal({ deployment: 'release' }, false), undefined);
});

it('SP-122 the modes a deployment offers are those it has a route for', () => {
  assert.deepEqual(deriveModes(routes), ['scripted']);
  assert.deepEqual(deriveModes({}), []);
  assert.equal(derivePolicy({}).opening.live.cap, '0');
});

it('SP-122, SP-36: a mode not configured is not offered and a maximum below the cap is refused', () => {
  const { settings } = admissionOver(serverOf({}).db);
  const { cap } = settings.policy.continuation.scripted;
  const refused = { refused: 'mode_unavailable' };
  assert.equal(modeRefusal(settings, 'scripted'), undefined);
  assert.deepEqual(modeRefusal({ ...settings, modes: [] }, 'live'), refused);
  assert.deepEqual(
    modeRefusal({ ...settings, modes: [] }, 'scripted'),
    refused,
  );
  assert.equal(
    admissionRefusal(settings, { ...step, maximum: cap }),
    undefined,
  );
  assert.deepEqual(
    admissionRefusal(settings, {
      ...step,
      maximum: String(BigInt(cap) - 1n),
    }),
    { refused: 'maximum_changed', maximum: cap },
  );
});

it('SP-122 SP-142 SP-32 an opening refused for several reasons names the mode, then inspection, then the maximum', () => {
  const { settings: config } = admissionOver(serverOf({}).db);
  const asked = {
    kind: 'opening',
    mode: 'live',
    maximum: '0',
    inspect: true,
  } as const;
  const release = { ...config, deployment: 'release' } as const;
  const policy = {
    ...config.policy,
    opening: {
      ...config.policy.opening,
      live: { ...config.policy.opening.live, cap: '5' },
    },
  };
  for (const [settings, refused] of [
    [{ ...release, policy, modes: [] }, 'mode_unavailable'],
    [{ ...release, policy, modes: ['live'] }, 'inspection_unavailable'],
    [{ ...config, policy, modes: ['live'] }, 'maximum_changed'],
  ] as const) {
    assert.equal(admissionRefusal(settings, asked)?.refused, refused);
  }
});

it('SP-202 an attempt in a mode with no writer route is a defect, never a refusal', () => {
  assert.throws(
    () => toUsageAllocation({}, 'live', 1n),
    /no live writer route/,
  );
});

it('SP-200 SP-98 the start offer is the policy’s maximum alone, read without the database, and only for an offered mode', () => {
  const { steps, config } = admissionOver(scriptedDatabase().db);
  assert.deepEqual(steps.readStartOffer('scripted'), {
    maximum: config.policy.opening.scripted.cap,
  });
  assert.equal(
    steps.readMaximum('continuation', 'scripted'),
    config.policy.continuation.scripted.cap,
  );
  assert.deepEqual(steps.readStartOffer('live'), {
    refused: 'mode_unavailable',
  });
  assert.deepEqual(steps.readStartOffer('slow'), {
    refused: 'invalid_input',
  });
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
    records: {
      readMode: () => Promise.resolve('scripted'),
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

const choice = { storyId: STORY, passage: 3, option: 1, maximum: '1000' };
const failed = { storyId: STORY, attemptId: ATTEMPT, maximum: '1000' };

it('SP-22 SP-23 SP-33 a choice made before is answered with its step, and one that may not be made is refused, each before anything is admitted', async () => {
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

it('SP-120 SP-140 a story is live or inspected only when its start wrote so', async () => {
  const setting = (rows: ScriptedAnswer) => {
    const expected: ExpectedStatement = {
      statement: 'from "story_setting"',
      answer: rows,
    };
    return new StepAdmissionRepository(() => NOW).findSetting(
      scriptedDatabase([expected]).db,
      STORY,
    );
  };
  assert.deepEqual(await setting([{ mode: 'live', inspect: false }]), {
    mode: 'live',
    inspect: false,
  });
  assert.deepEqual(await setting([{ mode: 'scripted', inspect: true }]), {
    mode: 'scripted',
    inspect: true,
  });
  assert.equal(await setting([]), undefined);
});

it('SP-120 a story that was started has a mode; one without a setting is a defect', async () => {
  const { db } = scriptedDatabase([
    { statement: 'from "story_setting"', answer: [] },
  ]);
  await assert.rejects(
    new StepAdmissionRepository(() => NOW).readMode(db, STORY),
    /has no setting/,
  );
});
