import { createHash } from 'node:crypto';

import { scriptedDatabase } from '@offscreen/db/testing';
import type { Refusal } from '@offscreen/story-play';
import type { InspectionSteps, StoryView } from '@offscreen/story-play/schemas';
import { expect, test, vi } from 'vitest';

import {
  makeAnswer,
  makePlayableCase,
  SUBMIT,
} from '../../test/fixtures/playable-case.js';
import type { ReplyQueueState } from './reply-queue.state.js';
import { TrialService } from './trial.service.js';
import type { TrialStory } from './trial.types.js';

const STORY = 'story-1';
const PROFILE = 'profile-1';
const STARTED = { storyId: STORY, stepId: null, replayed: false };
const STEP = { stepId: 'step', replayed: false };

function makeView(changes: Partial<StoryView> = {}): StoryView {
  return {
    storyId: STORY,
    title: 'The bell',
    mode: 'scripted',
    passage: null,
    continuation: null,
    mayChoose: false,
    ...changes,
  };
}

/** A story whose latest passage has this number. */
function makeTold(number: number, changes: Partial<StoryView> = {}): StoryView {
  return makeView({
    passage: {
      number,
      text: 'The bell rings.',
      content: 'present',
      options: [{ label: 'Wait' }, { label: 'Ring it again' }],
      profile: { id: PROFILE, revision: 1 },
      edition: 1,
      publishedAt: '2026-12-01T00:00:00.000Z',
    },
    ...changes,
  });
}

const SET_UP = makeView({
  setup: {
    current: 1,
    decisionOpen: true,
    commands: { beginStory: { setup: 1, revision: 1 } },
  },
});
const FAILED = makeTold(1, {
  continuation: { state: 'failed', reason: 'work_limit' },
});

interface Given {
  readonly start?: typeof STARTED | Refusal;
  /** What the story shows after each step; before the first it is set up. */
  readonly progress?: readonly StoryView[];
  /** How many requests each step makes of the model. */
  readonly asks?: readonly number[];
  readonly prepare?: () => Promise<string>;
  readonly awaitStep?: () => Promise<void>;
  /** What the Worker does once the trial is over; the SDK's own Worker stops. */
  readonly stop?: () => Promise<void>;
  readonly runUntil?: TrialStory['worker']['runUntil'];
  readonly interrupted?: AbortSignal;
  readonly inspected?: InspectionSteps;
}

/** A trial over a story that answers as told, and what was asked of it in order. */
function setup({
  start = STARTED,
  progress = [SET_UP, makeTold(1), makeTold(2)],
  asks = [1, 1, 1],
  prepare = async () => await Promise.resolve(PROFILE),
  awaitStep = async () => {
    await Promise.resolve();
  },
  stop = async () => {
    await Promise.resolve();
  },
  runUntil,
  interrupted = new AbortController().signal,
  inspected = [],
}: Given = {}) {
  const events: unknown[] = [];
  const { db } = scriptedDatabase([]);
  const answer = async <Answer>(event: unknown, value: Answer) => {
    events.push(event);
    return await Promise.resolve(value);
  };
  const open = (queue: ReplyQueueState): TrialStory => {
    const told = { steps: 0 };
    return {
      commands: {
        start: async (_person, request) => await answer(request, start),
        beginStory: async (_person, request) => await answer(request, STEP),
        choose: async (_person, request) => await answer(request, STEP),
      },
      reading: {
        readStory: async () =>
          await Promise.resolve(
            [SET_UP, ...progress][told.steps] ?? { refused: 'not_found' },
          ),
        readPrompts: async () =>
          await Promise.resolve({
            current: { revision: 1, prompt: 'A bell.' },
          }),
      },
      library: {
        // One document for each step that has ended, on a page of its own.
        listForParticipant: async (_person, { passage, cursor }) => {
          const number = cursor === undefined ? 0 : Number(cursor);
          return await Promise.resolve({
            items: [
              {
                documentId: `${String(passage)}-${String(number)}`,
                path: `${String(number)}.md`,
                versionId: 'v',
                atHand: false,
              },
            ].slice(0, told.steps > number || number === 0 ? 1 : 0),
            ...(number + 1 < told.steps && { next: String(number + 1) }),
          });
        },
        readForParticipant: async (_person, { passage, documentId }) =>
          await Promise.resolve({
            documentId,
            path: `${documentId.split('-')[1] ?? ''}.md`,
            versionId: 'v',
            text: `As of passage ${String(passage)}.`,
            content: 'present',
          }),
      },
      inspection: {
        listSteps: async () => await Promise.resolve(inspected),
      },
      latestAttempt: () => `attempt-${String(told.steps + 1)}`,
      awaitLatestAttempt: async () => {
        await Promise.all(
          Array.from({ length: asks[told.steps] ?? 0 }, async () => {
            try {
              await queue.script(new TextEncoder().encode('request'));
            } catch {
              // A replay that misses throws, and the step of Story Play goes on to its end.
            }
          }),
        );
        told.steps += 1;
        await awaitStep();
      },
      worker: {
        runUntil:
          runUntil ??
          (async (playing) => {
            try {
              return await (typeof playing === 'function'
                ? playing()
                : playing);
            } finally {
              events.push('worker stopped');
              await stop();
            }
          }),
      },
    };
  };
  const trialService = new TrialService(
    async () =>
      await Promise.resolve({
        db,
        owner: db,
        close: async () => {
          await answer('database closed', undefined);
        },
      }),
    { prepare },
    async (_db, _played, queue) => await Promise.resolve(open(queue)),
    interrupted,
  );
  return { trialService, events };
}

const CLOSED = ['worker stopped', 'database closed'];

async function waitForever(): Promise<never> {
  return await new Promise<never>(() => undefined);
}

/** A clock for the deadline that the test moves itself. */
function stopDeadline() {
  const deadline = new AbortController();
  const limits = vi
    .spyOn(AbortSignal, 'timeout')
    .mockReturnValue(deadline.signal);
  return { deadline, limits };
}

test('EVL-24 a trial starts the story, begins it after its setup and then chooses', async () => {
  const { trialService, events } = setup();

  const { end } = await trialService.playTrial(
    makePlayableCase({ instructions: 'Be brief.' }),
  );

  expect(end).toStrictEqual({ kind: 'played' });
  expect(events).toStrictEqual([
    {
      clientKey: 'evaluation',
      mode: 'scripted',
      inspect: true,
      prompt: 'A bell.',
      profile: { id: PROFILE, revision: 1 },
      storytellerPrompt: 'Be brief.',
    },
    { storyId: STORY, setup: 1, revision: 1 },
    { storyId: STORY, passage: 1, option: 1 },
    ...CLOSED,
  ]);
});

test('EVL-24 a case with a starting Library is started from it, and its history is played first', async () => {
  const { trialService, events } = setup({
    progress: [makeTold(1), makeTold(2)],
    asks: [1, 1],
  });
  const played = makePlayableCase({
    documents: [{ path: 'Bell.md', text: '# Bell' }],
    content: {
      history: [{ step: 'opening', replies: [SUBMIT] }],
      steps: [{ choose: 0 }],
    },
    answer: [[SUBMIT]],
  });

  const { end } = await trialService.playTrial(played);

  expect(end).toStrictEqual({ kind: 'played' });
  expect(events[0]).toMatchObject({ starter: 'evaluation' });
  expect(events.slice(1)).toStrictEqual([
    { storyId: STORY, setup: 1, revision: 1 },
    { storyId: STORY, passage: 1, option: 0 },
    ...CLOSED,
  ]);
});

test.each([
  { start: { ...STARTED, replayed: true } },
  { start: { refused: 'start_conflict' as const } },
])(
  'EVL-23 a start answered with $start breaks the trial as shared state',
  async ({ start }) => {
    const { trialService, events } = setup({ start });

    const { end } = await trialService.playTrial(makePlayableCase());

    expect(end).toStrictEqual({ kind: 'broken', reason: 'shared_state' });
    expect(events.slice(1)).toStrictEqual(CLOSED);
  },
);

test('EVL-25 the trial ends with the step whose replies ran out', async () => {
  const { trialService, events } = setup({ asks: [2] });

  const { end } = await trialService.playTrial(makePlayableCase());

  expect(end).toStrictEqual({ kind: 'broken', reason: 'replies_ran_out' });
  expect(events.slice(1)).toStrictEqual(CLOSED);
});

test('EVL-54 the trial ends with the step that left replies over', async () => {
  const { trialService } = setup({ asks: [1, 0] });

  const { end } = await trialService.playTrial(makePlayableCase());

  expect(end).toStrictEqual({ kind: 'broken', reason: 'replies_left_over' });
});

test('EVL-48 a failed measured step ends the trial with its number and reason', async () => {
  const { trialService } = setup({ progress: [SET_UP, FAILED] });

  const { end } = await trialService.playTrial(makePlayableCase());

  expect(end).toStrictEqual({ kind: 'failed', step: 2, reason: 'work_limit' });
});

test('EVL-55 a failed step of the history breaks the trial', async () => {
  const { trialService } = setup({ progress: [FAILED] });
  const played = makePlayableCase({
    content: {
      history: [{ step: 'setup', replies: [SUBMIT] }],
      steps: ['opening'],
    },
    answer: [[SUBMIT]],
  });

  const { end } = await trialService.playTrial(played);

  expect(end).toStrictEqual({
    kind: 'broken',
    reason: 'history_failed: work_limit',
  });
});

test('EVL-59 a refused command breaks the trial', async () => {
  const { trialService, events } = setup({
    start: { refused: 'profile_unavailable' },
  });

  const { end } = await trialService.playTrial(makePlayableCase());

  expect(end).toStrictEqual({
    kind: 'broken',
    reason: 'start: profile_unavailable',
  });
  expect(events.slice(1)).toStrictEqual(CLOSED);
});

test.each([
  {
    missing: 'an opening that the setup does not offer',
    progress: [makeView()],
    reason: 'beginStory: the setup does not offer it',
  },
  {
    missing: 'a choice without a passage',
    progress: [SET_UP, makeView()],
    reason: 'choose: the story has no passage',
  },
])('EVL-59 $missing breaks the trial', async ({ progress, reason }) => {
  const { trialService } = setup({ progress });

  const { end } = await trialService.playTrial(makePlayableCase());

  expect(end).toStrictEqual({ kind: 'broken', reason });
});

test('EVL-59 a step still being written when its Workflow has ended breaks the trial', async () => {
  const { trialService } = setup({
    progress: [
      makeView({ continuation: { state: 'writing', activity: 'drafting' } }),
    ],
  });

  const { end } = await trialService.playTrial(makePlayableCase());

  expect(end).toStrictEqual({
    kind: 'broken',
    reason: 'the Workflow ended before its step did',
  });
});

test('EVL-22 EVL-59 a trial that cannot be prepared is broken, and its database is closed', async () => {
  const { trialService, events } = setup({
    prepare: async () => await Promise.reject(new Error('no profile')),
  });

  const { end } = await trialService.playTrial(makePlayableCase());

  expect(end).toStrictEqual({ kind: 'broken', reason: 'no profile' });
  expect(events).toStrictEqual(['database closed']);
});

test('EVL-59 a Workflow that fails breaks the trial', async () => {
  const { trialService, events } = setup({
    awaitStep: async () => {
      await Promise.reject(new Error('Workflow execution failed'));
    },
  });

  const { end } = await trialService.playTrial(makePlayableCase());

  expect(end).toStrictEqual({
    kind: 'broken',
    reason: 'Workflow execution failed',
  });
  expect(events.slice(1)).toStrictEqual(CLOSED);
});

test.each([
  {
    worker: 'fails by itself',
    error: new Error('Worker terminated', {
      cause: { workerError: new Error('no memory') },
    }),
    reason: 'Worker terminated: no memory',
  },
  {
    worker: 'has already stopped',
    error: new Error('Poller was already started'),
    reason: 'Poller was already started',
  },
])(
  'EVL-59 a Worker that $worker during a step breaks the trial, and its database is closed',
  async ({ error, reason }) => {
    const { trialService, events } = setup({
      awaitStep: waitForever,
      runUntil: async () => await Promise.reject(error),
    });

    const { end } = await trialService.playTrial(makePlayableCase());

    expect(end).toStrictEqual({ kind: 'broken', reason });
    expect(events.at(-1)).toBe('database closed');
  },
);

test('EVL-26 a trial that has not ended after 60 seconds is broken and everything is closed', async () => {
  const { deadline, limits } = stopDeadline();
  const { trialService, events } = setup({
    awaitStep: async () => {
      deadline.abort();
      await waitForever();
    },
  });

  const { end } = await trialService.playTrial(makePlayableCase());

  expect(end).toStrictEqual({ kind: 'broken', reason: 'deadline' });
  expect(limits.mock.calls).toStrictEqual([[60_000]]);
  expect(events.slice(1)).toStrictEqual(CLOSED);
});

test('EVL-26 the deadline holds for the preparation as well', async () => {
  const { deadline } = stopDeadline();
  const { trialService, events } = setup({
    prepare: async () => {
      deadline.abort();
      return await waitForever();
    },
  });

  const { end } = await trialService.playTrial(makePlayableCase());

  expect(end).toStrictEqual({ kind: 'broken', reason: 'deadline' });
  expect(events).toStrictEqual(['database closed']);
});

const HANGING = async () => await Promise.reject(new Error('did not stop'));

test('EVL-66 a trial that met its deadline stays so when its Worker does not stop', async () => {
  const { deadline } = stopDeadline();
  const { trialService, events } = setup({
    awaitStep: async () => {
      deadline.abort();
      await waitForever();
    },
    stop: HANGING,
  });

  const { end } = await trialService.playTrial(makePlayableCase());

  expect(end).toStrictEqual({ kind: 'broken', reason: 'deadline' });
  expect(events.slice(1)).toStrictEqual(CLOSED);
});

test('EVL-66 a trial that ended as failed stays so when its Worker does not stop', async () => {
  const { trialService } = setup({
    progress: [SET_UP, FAILED],
    stop: HANGING,
  });

  const { end } = await trialService.playTrial(makePlayableCase());

  expect(end).toStrictEqual({ kind: 'failed', step: 2, reason: 'work_limit' });
});

test('EVL-65 an interrupt ends the trial at once and everything is closed', async () => {
  const interrupt = new AbortController();
  const { trialService, events } = setup({
    interrupted: interrupt.signal,
    awaitStep: async () => {
      interrupt.abort();
      await waitForever();
    },
  });

  const { end } = await trialService.playTrial(makePlayableCase());

  expect(end).toStrictEqual({ kind: 'broken', reason: 'interrupted' });
  expect(events.slice(1)).toStrictEqual(CLOSED);
});

/** What the inspection shows of one step with calls of these outputs. */
function makeInspected(outputs: readonly (string | null)[]): InspectionSteps {
  return [
    {
      stepId: 'step',
      mode: 'scripted',
      configuration: {
        revision: 1,
        profile: null,
        ownStorytellerPrompt: false,
      },
      passage: 1,
      workspace: [],
      attempts: [
        {
          attemptId: 'attempt-1',
          state: 'published',
          failure: null,
          coverage: { calls: 'recorded', toolCalls: 'recorded' },
          calls: outputs.map((output) => ({
            input: '{}',
            inputContent: 'present' as const,
            output,
            outputContent: output === null ? null : ('present' as const),
            sentWith: {
              instructions: {},
              model: 'evaluation/scripted',
              tools: [],
              settings: {},
            },
          })),
          toolCalls: [],
          published: [],
          expense: '5',
        },
      ],
    },
  ];
}

const OUTPUT = JSON.stringify({ usage: { inputTokens: 4, outputTokens: 3 } });

test('EVL-11 EVL-21 EVL-46 EVL-51 EVL-56 each step keeps its state and replies, with the prompt and the Library before it', async () => {
  const { trialService } = setup({
    progress: [makeTold(1), makeTold(2, { passage: null })],
    asks: [1, 1],
  });
  const played = makePlayableCase({
    documents: [{ path: 'Bell.md', text: '# Bell' }],
    content: {
      history: [{ step: 'opening', replies: [SUBMIT] }],
      steps: [{ choose: 0 }],
    },
    answer: [[SUBMIT]],
  });

  const trial = await trialService.playTrial(played);

  expect(trial.prompt).toBe('A bell.');
  // After the history, as of its passage.
  expect(trial.libraryBefore).toStrictEqual([
    { path: '0.md', text: 'As of passage 1.' },
  ]);
  expect(trial.steps).toStrictEqual([
    {
      step: 'opening',
      replies: [SUBMIT],
      state: {
        passage: {
          text: 'The bell rings.',
          options: ['Wait', 'Ring it again'],
          ends: false,
        },
        library: [{ path: '0.md', text: 'As of passage 1.' }],
      },
    },
    {
      step: { choose: 0 },
      measured: 1,
      replies: [SUBMIT],
      // A view without a passage is a setup, whose Library is that of passage 0.
      state: {
        library: [
          { path: '0.md', text: 'As of passage 0.' },
          { path: '1.md', text: 'As of passage 0.' },
        ],
      },
    },
  ]);
});

test('EVL-45 a trial keeps its attempts and the digest of every request', async () => {
  const { trialService } = setup();

  const trial = await trialService.playTrial(makePlayableCase());

  expect(trial.attempts).toStrictEqual(['attempt-1', 'attempt-2', 'attempt-3']);
  expect(trial.requests).toHaveLength(3);
  expect(new Set(trial.requests).size).toBe(1);
  expect(trial.requests[0]).toMatch(/^[0-9a-f]{64}$/u);
});

test('EVL-46 EVL-48 a failed step is kept with its reason and no state', async () => {
  const { trialService } = setup({ progress: [SET_UP, FAILED] });

  const trial = await trialService.playTrial(makePlayableCase());

  expect(trial.steps[1]).toStrictEqual({
    step: 'opening',
    measured: 2,
    replies: [SUBMIT],
    failure: 'work_limit',
  });
});

test.each([
  {
    outputs: [OUTPUT, OUTPUT],
    tokens: { input: 8, output: 6 },
  },
  { outputs: [OUTPUT, null], tokens: 'not recorded', cost: 'not recorded' },
])(
  'EVL-32 model, calls, tokens and cost are those of the inspection, with tokens $tokens',
  async ({ outputs, tokens, cost = '5' }) => {
    const { trialService } = setup({ inspected: makeInspected(outputs) });

    const { facts } = await trialService.playTrial(makePlayableCase());

    expect(facts).toStrictEqual({
      model: 'evaluation/scripted',
      calls: 2,
      tokens,
      costMicrousd: cost,
    });
  },
);

test('EVL-32 of a broken trial nothing is recorded about the model', async () => {
  const { trialService } = setup({ asks: [2] });

  const { facts } = await trialService.playTrial(makePlayableCase());

  expect(facts).toStrictEqual({
    model: 'not recorded',
    calls: 'not recorded',
    tokens: 'not recorded',
    costMicrousd: 'not recorded',
  });
});

test.each([
  { ended: 'deadline', stop: 'deadline' },
  { ended: 'an interrupt', stop: 'interrupted' },
  { ended: 'a Workflow that fails', stop: 'Workflow execution failed' },
])(
  'EVL-45 EVL-46 a trial ended by $ended keeps the attempt and the replies of the step it was in',
  async ({ stop }) => {
    const { deadline } = stopDeadline();
    const interrupt = new AbortController();
    const { trialService } = setup({
      interrupted: interrupt.signal,
      awaitStep: async () => {
        if (stop === 'deadline') {
          deadline.abort();
        } else if (stop === 'interrupted') {
          interrupt.abort();
        } else {
          throw new Error(stop);
        }
        await waitForever();
      },
    });

    const trial = await trialService.playTrial(makePlayableCase());

    expect(trial.end).toStrictEqual({ kind: 'broken', reason: stop });
    expect(trial.attempts).toStrictEqual(['attempt-1']);
    expect(trial.steps).toStrictEqual([
      { step: 'setup', measured: 1, replies: [SUBMIT] },
    ]);
  },
);

const DIGEST = createHash('sha256').update('request').digest('hex');

test('EVL-78 EVL-81 a replay that takes every recorded answer plays, whatever replies the case has', async () => {
  const { trialService } = setup();

  const { end, steps } = await trialService.playTrial(
    makePlayableCase({ answer: [[], [], []] }),
    [makeAnswer(DIGEST), makeAnswer(DIGEST), makeAnswer(DIGEST)],
  );

  expect(end).toStrictEqual({ kind: 'played' });
  expect(steps.map(({ replies }) => replies)).toStrictEqual([[], [], []]);
});

test.each([
  { outcome: 'passes', progress: [SET_UP] },
  { outcome: 'fails', progress: [FAILED] },
])(
  'EVL-80 a replayed request without an answer breaks the trial with its digest, when its step $outcome',
  async ({ progress }) => {
    const { trialService } = setup({
      progress,
      awaitStep: async () => {
        await Promise.resolve();
      },
    });

    const { end } = await trialService.playTrial(makePlayableCase(), [
      makeAnswer(),
    ]);

    expect(end).toStrictEqual({
      kind: 'broken',
      reason: `not_recorded ${DIGEST}`,
    });
  },
);

test('EVL-81 a replay that leaves recorded answers unused is broken', async () => {
  const { trialService } = setup({ asks: [1, 1, 0] });

  const { end } = await trialService.playTrial(makePlayableCase(), [
    makeAnswer(DIGEST),
    makeAnswer(DIGEST),
    makeAnswer(DIGEST),
  ]);

  expect(end).toStrictEqual({
    kind: 'broken',
    reason: 'recording_left_over',
  });
});

test.each([{ next: 'a deadline' }, { next: 'a Workflow that fails' }])(
  'EVL-80 a miss is the reason also when $next follows it',
  async ({ next }) => {
    const { deadline } = stopDeadline();
    const { trialService } = setup({
      awaitStep: async () => {
        if (next === 'a deadline') {
          deadline.abort();
          await waitForever();
        }
        throw new Error('Workflow execution failed');
      },
    });

    const { end } = await trialService.playTrial(makePlayableCase(), [
      makeAnswer(),
    ]);

    expect(end).toStrictEqual({
      kind: 'broken',
      reason: `not_recorded ${DIGEST}`,
    });
  },
);

test('EVL-81 a replayed trial that failed stays failed with answers unused', async () => {
  const { trialService } = setup({ progress: [FAILED] });

  const { end } = await trialService.playTrial(makePlayableCase(), [
    makeAnswer(DIGEST),
    makeAnswer(DIGEST),
  ]);

  expect(end).toStrictEqual({ kind: 'failed', step: 1, reason: 'work_limit' });
});
