// Specification: what publishing a sealed attempt does and whom it tells (SP-80 to SP-85, SP-180,
// SP-204, SP-224). The rows are fakes and Usage is its fake; what is stored is proved in
// publication.integration.
import assert from 'node:assert/strict';
import { createModelExecutionServices } from '@offscreen/model-execution';
import { it } from 'node:test';
import { ChangeNoticeService } from '../../../src/progress/change-notice.service.js';
import { SealedAttemptService } from '../../../src/publishing-a-passage/sealed-attempt.service.js';
import type { FakeUsage } from '@offscreen/usage/testing';
import { createStoryTransactionServices } from '@offscreen/stories';
import type { StepRow } from '../../../src/publication/publish-proposal.js';
import { PublishPassageService } from '../../../src/publishing-a-passage/publish-passage.service.js';
import { describeUncommitted } from '../../../src/publishing-a-passage/publish-passage.rules.js';
import { AttemptOperationService } from '../../../src/spending/attempt-operation.service.js';
import { StoryAccessService } from '../../../src/story-access/story-access.service.js';
import { prepareText } from '../../../src/text.js';
import {
  ATTEMPT,
  NOW,
  OPERATION,
  STORY,
  USER,
  erasedScope,
  memberRow,
  serverOf,
  storyRow,
  storyUsage,
} from './illustration-fixtures.js';

const { stories, participants } = createStoryTransactionServices();

const proposal = {
  title: 'Night',
  passage: { text: 'The tide turns.' },
  options: [{ label: 'Wait' }, { label: 'Go' }],
  publish: [],
  remove: [],
  atHand: [],
};

const sealedRow: StepRow = {
  attempt: {
    id: ATTEMPT,
    storyId: STORY,
    stepId: 'step',
    number: 1,
    state: 'sealed',
    actorId: USER,
    operationId: OPERATION,
    executionRef: 'run-1',
    capMicrousd: 500,
    startDeadline: NOW.toISOString(),
    startedAt: NOW.toISOString(),
    cancelRequestedAt: null,
    failureReason: null,
    proposal,
    recoveryExaminedAt: NOW.toISOString(),
    createdAt: NOW.toISOString(),
    updatedAt: NOW.toISOString(),
  },
  step: {
    id: 'step',
    storyId: STORY,
    base: 0,
    kind: 'opening',
    configurationRevision: 1,
    capture: {},
    publishedPassage: null,
    createdAt: NOW.toISOString(),
  },
};

interface Case {
  readonly row?: StepRow;
  /** The attempt is gone, before the story is found or once it is locked. */
  readonly gone?: 'at once' | 'when locked';
  readonly mayPlay?: boolean;
  readonly erased?: boolean;
  readonly tell?: (usage: FakeUsage) => void;
}

const tally = { toolCalls: 2, refusedCalls: 0 };

/** Publishes as `run-1` and lists what was saved, closed and told, in order. */
async function publish({
  row = sealedRow,
  gone,
  mayPlay = true,
  erased = false,
  tell,
}: Case) {
  const done: unknown[] = [];
  const note = (...entry: unknown[]) => {
    done.push(entry);
    return Promise.resolve();
  };
  const { db } = serverOf(
    { story: [storyRow()], story_member: [memberRow(mayPlay)] },
    erased ? [erasedScope] : [],
  );
  const usage = storyUsage({ execution: 'run-1' });
  tell?.(usage);
  const operations = new AttemptOperationService(
    db,
    usage.services,
    createModelExecutionServices({
      db,
      usage: usage.services,
      clock: () => NOW,
    }),
    stories,
  );
  const service = new PublishPassageService(
    operations,
    new SealedAttemptService(
      {
        find: () => Promise.resolve(row),
        readSealedTexts: async () => ({
          passage: await prepareText('The tide turns.'),
          files: new Map(),
        }),
        findStoryId: () =>
          Promise.resolve(gone === 'at once' ? undefined : STORY),
        lockWithStep: () =>
          Promise.resolve(gone === undefined ? row : undefined),
        markFenced: (_tx, attemptId) => note('fenced', attemptId),
      },
      new StoryAccessService(stories, participants),
      operations,
      {
        deliver: async () => {
          await note('saved');
          return 1;
        },
      },
    ),
    new ChangeNoticeService((storyId) => note('announced', storyId)),
    {
      reportEnd: (attemptId, end) => note('reported', attemptId, end),
    },
  );
  const outcome = await service
    .publish(ATTEMPT, 'run-1', tally)
    .catch((error: unknown) => error);
  return {
    outcome,
    done,
    closed: usage.inputsOf('closeOperation').map((close) => close.outcome),
  };
}

it('SP-80 SP-180 SP-224 a sealed attempt is saved and closed as delivered, then its readers and the host are told', async () => {
  const { outcome, done, closed } = await publish({});
  assert.deepEqual(outcome, { state: 'published', passage: 1 });
  assert.deepEqual(closed, ['delivered']);
  assert.deepEqual(done, [
    ['saved'],
    ['announced', STORY],
    ['reported', ATTEMPT, { outcome: 'published', tally }],
  ]);
});

it('SP-85 SP-224 when the participant may no longer play, the attempt is fenced, closed as failed and reported as cancelled', async () => {
  const { outcome, done, closed } = await publish({ mayPlay: false });
  assert.deepEqual(outcome, { state: 'fenced' });
  assert.deepEqual(closed, ['failed']);
  assert.deepEqual(done, [
    ['fenced', ATTEMPT],
    ['announced', STORY],
    ['reported', ATTEMPT, { outcome: 'failed', reason: 'cancelled', tally }],
  ]);
});

it('SP-82 SP-224 a passage published before is answered and announced again, and reported no second time', async () => {
  const row = {
    ...sealedRow,
    step: { ...sealedRow.step, publishedPassage: 7 },
  };
  const { outcome, done, closed } = await publish({ row });
  assert.deepEqual(outcome, { state: 'published', passage: 7 });
  assert.deepEqual(done, [['announced', STORY]]);
  assert.deepEqual(closed, []);
});

it('SP-80 an attempt that is not sealed or is gone is refused, and nobody is told', async () => {
  const row = {
    ...sealedRow,
    attempt: { ...sealedRow.attempt, state: 'running' },
  };
  const { outcome, done } = await publish({ row });
  assert.deepEqual(outcome, { state: 'refused' });
  assert.deepEqual(done, []);
  for (const gone of ['at once', 'when locked'] as const) {
    const missing = await publish({ gone });
    assert.deepEqual(missing.outcome, { state: 'refused' });
    assert.deepEqual(missing.done, []);
  }
});

it('SP-80 SP-204 an erased story, or an operation another end closed, cancels the publication and tells nobody', async () => {
  const cases: Case[] = [
    { erased: true },
    {
      tell: (usage) => {
        usage.answer('deliverability', { status: 'closed' });
      },
    },
  ];
  for (const given of cases) {
    const { outcome, done } = await publish(given);
    assert.deepEqual(outcome, { state: 'cancelled' });
    assert.deepEqual(done, []);
  }
  const late = await publish({
    tell: (usage) => {
      usage.answer('closeOperation', { status: 'conflict' });
    },
  });
  assert.deepEqual(late.outcome, { state: 'cancelled' });
  assert.deepEqual(late.done, [['saved']]);
});

it('SP-80 SP-82 a publication that did not commit, or a proposal that cannot be read, is an error', async () => {
  const busy = await publish({
    tell: (usage) => {
      usage.answer('financeTransaction', { status: 'denied', reason: 'busy' });
    },
  });
  assert.ok(busy.outcome instanceof Error);
  assert.match(busy.outcome.message, /publication not committed: denied/);
  assert.match(
    describeUncommitted('commitUnknown'),
    /outcome is unknown; publish again/,
  );
  const unfenced = await publish({
    mayPlay: false,
    tell: (usage) => {
      usage.answer('closeOperation', { status: 'conflict' });
    },
  });
  assert.ok(unfenced.outcome instanceof Error);
  assert.match(unfenced.outcome.message, /fenced close refused: conflict/);
  assert.deepEqual(unfenced.done, [['fenced', ATTEMPT]]);
  const row = {
    ...sealedRow,
    attempt: { ...sealedRow.attempt, proposal: {} },
  };
  const { outcome } = await publish({ row });
  assert.ok(outcome instanceof Error);
  assert.match(outcome.message, /the sealed proposal does not parse/);
});
