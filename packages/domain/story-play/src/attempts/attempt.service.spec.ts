// Specification: an admitted attempt's whole life: one execution, permission to go on, its end and the
// report of it (SP-45, SP-46, SP-50, SP-64, SP-80 to SP-85, SP-202, SP-207, SP-224, SP-227).
// Usage is its fake and the rows are scripted; that the locks hold is proved in the integration suites.
import { ParticipantService } from '../story/participant.service.js';
import { openAccounts } from '../../test/fixtures/open-accounts.js';
import { StorySettingRepository } from '../story/story-setting.repository.js';
import assert from 'node:assert/strict';
import { it } from 'vitest';
import {
  storedRows,
  type ExpectedStatement,
  type Statement,
} from '@offscreen/db/testing';
import { modelCall } from '@offscreen/model-execution/db';
import type { FakeUsage, SeededAttempt } from '@offscreen/usage/testing';
import { AttemptCancellation } from './attempt-cancellation.state.js';
import { AttemptRepository } from './attempt.repository.js';
import { AttemptReportService } from './attempt-report.service.js';
import { AttemptService } from './attempt.service.js';
import type { Delivery } from './attempt.types.js';
import { storyAttempt, storyStep } from '../db/tables/progression.table.js';
import type { AttemptEndReport } from '../story/attempt-end.types.js';
import type { RunningAttempt } from '../story/running-attempt.types.js';
import { StoryAccessService } from '../story/story-access.service.js';
import { StoryHostClient } from '../story/story-host.client.js';
import { StoryErased } from '../story/story-play.errors.js';
import { createStoryServices } from '@offscreen/stories';
import { createTextStore } from '@offscreen/text-versioning/store';
import {
  configOver,
  spendingOver,
} from '../../test/fixtures/illustration-config.js';
import {
  ATTEMPT,
  NOW,
  OPERATION,
  STORY,
  USER,
  erasedScope,
  memberRow,
  rowOf,
  serverOf,
  storyRow,
  storyUsage,
  writes,
} from '../../test/fixtures/illustration-fixtures.js';

const { stories, members, captures, receipts } = createStoryServices();

const STEP = '00000000-0000-4000-8000-0000000000c1';

interface Case {
  readonly state?: string;
  readonly boundTo?: string;
  readonly startedAt?: string | null;
  readonly kind?: string;
  readonly asked?: string | null;
  readonly reason?: string;
  readonly proposal?: object;
  /** The attempt is gone, at once or after it was first read. */
  readonly gone?: 'at once' | 'when locked';
  readonly publishedPassage?: number;
  readonly setupNumber?: number;
  readonly mayPlay?: boolean;
  readonly calls?: Parameters<typeof storyUsage>[0];
  readonly tell?: (usage: FakeUsage) => void;
  readonly extra?: readonly ExpectedStatement[];
}

/** The service over the case's attempt, step, member and operation; the rows stay as the case gives them. */
function serviceOver(given: Case) {
  const row = rowOf(storyAttempt, {
    id: ATTEMPT,
    step_id: STEP,
    story_id: STORY,
    operation_id: OPERATION,
    actor_id: USER,
    state: given.state ?? 'running',
    // An admitted attempt reads as bound once `begin` has bound it.
    execution_ref:
      given.boundTo ?? (given.state === 'admitted' ? 'run-1' : null),
    started_at: given.startedAt === undefined ? NOW.toISOString() : null,
    cancel_requested_at: given.asked ?? null,
    failure_reason: given.reason ?? null,
    cap_microusd: 500,
    proposal: given.proposal ?? null,
  });
  const step = rowOf(storyStep, {
    id: STEP,
    base: 0,
    story_id: STORY,
    kind: given.kind ?? 'opening',
    published_passage: given.publishedPassage ?? null,
    setup_number: given.setupNumber ?? null,
  });
  const prefixed = Object.fromEntries(
    Object.entries(row).map(([name, value]) => [`attempt_${name}`, value]),
  );
  const joined: ExpectedStatement = {
    statement: 'from "story_attempt" inner join "story_step"',
    values: [ATTEMPT],
    answer:
      given.gone === 'at once' ? [] : [{ ...prefixed, ...step, number: null }],
    optional: true,
  };
  const { db, statements } = serverOf(
    {
      story: [storyRow()],
      story_member: [memberRow(given.mayPlay ?? true)],
      story_attempt: given.gone === undefined ? [row] : [],
    },
    [
      ...(given.extra ?? []),
      joined,
      {
        statement: 'update "story_attempt" set',
        values: [ATTEMPT],
        answer: storedRows([row]),
        optional: true,
      },
    ],
  );
  const usage = storyUsage({
    ...(given.boundTo !== undefined && { execution: given.boundTo }),
    ...given.calls,
  });
  given.tell?.(usage);
  const { config } = configOver(db, { usage });
  const done: unknown[] = [];
  const reports: AttemptEndReport[] = [];
  const host = new StoryHostClient(
    {
      startAttempt: () => Promise.resolve(),
      notify: (storyId) => void done.push(['announced', storyId]),
      attemptEnded: (report) => {
        reports.push(report);
        done.push(['reported', report.outcome, report.reason]);
      },
    },
    [],
  );
  const records = new AttemptRepository(db, () => NOW);
  const spending = spendingOver(config);
  const service = new AttemptService(
    records,
    spending,
    new StoryAccessService(
      db,
      stories,
      new ParticipantService(members, openAccounts),
      captures,
      receipts,
      new StorySettingRepository(),
    ),
    host,
    createTextStore(),
    new AttemptReportService(
      records,
      spending,
      // No host here takes a trace.
      { trace: () => Promise.reject(new Error('no trace is asked for')) },
      host,
      () => NOW,
    ),
  );
  return { service, statements, usage, done, reports };
}

const running: RunningAttempt = {
  attemptId: ATTEMPT,
  storyId: STORY,
  stepId: STEP,
  base: 0,
  kind: 'opening',
  mode: 'scripted',
  actorId: USER,
  operationId: OPERATION,
  executionRef: 'run-1',
  startedAt: NOW,
  capMicrousd: 1,
};

const run = { attemptId: ATTEMPT, executionRef: 'run-1' };

const writer = () => undefined;

it('SP-50 an admitted attempt is bound to its execution, set running and answered with who it is for', async () => {
  const { service, statements, usage } = serviceOver({ state: 'admitted' });
  const answer = await service.begin(run, writer);
  assert.ok(answer.kind === 'running');
  assert.deepEqual(answer.attempt, {
    ...running,
    capMicrousd: answer.attempt.capMicrousd,
  });
  assert.deepEqual(usage.inputsOf('bindExecution'), [
    { operationId: OPERATION, execution: 'run-1' },
  ]);
  assert.equal(writes(statements, 'update', 'story_attempt').length, 1);
});

it('SP-51 the same execution delivered again continues, and binds and writes nothing', async () => {
  const { service, statements, usage } = serviceOver({
    boundTo: 'run-1',
    kind: 'continuation',
  });
  const answer = await service.begin(run, writer);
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
    assert.deepEqual(await serviceOver(given).service.begin(run, writer), {
      kind: 'other',
      state: given.state,
    });
  }
  assert.deepEqual(
    await serviceOver({ gone: 'at once' }).service.begin(run, writer),
    { kind: 'other', state: 'no attempt' },
  );
  const removed = serviceOver({ state: 'admitted', gone: 'when locked' });
  assert.deepEqual(await removed.service.begin(run, writer), {
    kind: 'other',
    state: 'missing',
  });
});

it('SP-202 an attempt in a mode this Worker does not write in is refused before it is touched', async () => {
  const { service, usage } = serviceOver({ state: 'admitted' });
  const refused = (mode: string) => {
    throw new Error(`this Worker has no ${mode} route`);
  };
  await assert.rejects(service.begin(run, refused), /no scripted route/);
  assert.deepEqual(usage.inputsOf('bindExecution'), []);
});

it('SP-50 an attempt that could not be bound or committed is an error, and is not run', async () => {
  const unbound = serviceOver({
    state: 'admitted',
    tell: (usage) => {
      usage.answer('bindExecution', {
        kind: 'refused',
        code: 'not_authorized',
      });
    },
  });
  await assert.rejects(
    unbound.service.begin(run, writer),
    /the operation was not bound: refused/,
  );
  const busy = serviceOver({
    state: 'admitted',
    tell: (usage) => {
      usage.answer('financeTransaction', { kind: 'refused', code: 'busy' });
    },
  });
  await assert.rejects(
    busy.service.begin(run, writer),
    /the attempt was not begun: refused/,
  );
  const unstarted = serviceOver({ boundTo: 'run-1', startedAt: null });
  await assert.rejects(
    unstarted.service.begin(run, writer),
    /bound attempt has no start time/,
  );
});

it('SP-51 SP-248 an attempt is read for the execution it is bound to, sealed or ended too', async () => {
  for (const state of ['running', 'sealed', 'published', 'failed']) {
    const { service } = serviceOver({ state, boundTo: 'run-1' });
    const read = await service.readOwned(run, 'scripted');
    assert.equal(read.executionRef, 'run-1', state);
    assert.equal(read.attemptId, ATTEMPT, state);
  }
});

it('SP-52 an attempt read by a call that carries its mode asks Usage nothing', async () => {
  const { service, usage } = serviceOver({ boundTo: 'run-1' });
  assert.equal((await service.readOwned(run, 'live')).mode, 'live');
  assert.deepEqual(usage.inputsOf('findOperation'), []);
});

it('SP-51 an attempt of another execution, of none or gone is not read', async () => {
  for (const given of [
    { state: 'running', boundTo: 'run-2' },
    { state: 'sealed', boundTo: 'run-2' },
    { state: 'running' },
    { gone: 'at once' },
  ] as const) {
    await assert.rejects(
      serviceOver(given).service.readOwned(run, 'scripted'),
      /not this execution/,
    );
  }
});

it('SP-207 SP-64 a turn goes on only while its attempt runs, nobody asked to cancel it and its participant may play', async () => {
  for (const [state, asked, mayPlay, stopped] of [
    ['running', null, true, false],
    ['failed', null, true, true],
    ['running', NOW.toISOString(), true, true],
    ['running', null, false, true],
  ] as const) {
    const { service } = serviceOver({ state, asked, mayPlay });
    const cancellation = new AttemptCancellation(new AbortController().signal);
    await service.stopIfWithdrawn(running, cancellation);
    assert.equal(cancellation.signal.aborted, stopped);
  }
});

it('SP-64 a turn once stopped is not asked about again', async () => {
  const { service, statements } = serviceOver({ state: 'failed' });
  const cancellation = new AttemptCancellation(new AbortController().signal);
  await service.stopIfWithdrawn(running, cancellation);
  const { length } = statements;
  await service.stopIfWithdrawn(running, cancellation);
  assert.equal(statements.length, length);
});

it('SP-64 a turn does not go on in an erased story, whether or not it was asked to cancel', async () => {
  const { service } = serviceOver({ extra: [erasedScope] });
  const cancellation = new AttemptCancellation(new AbortController().signal);
  await service.stopIfWithdrawn(running, cancellation);
  assert.equal(cancellation.signal.aborted, true);
});

it('SP-204 SP-318 nothing is sealed in an erased story, which is asked under the story’s lock', async () => {
  const { service, statements } = serviceOver({ extra: [erasedScope] });
  const sealed = await service.seal(ATTEMPT, {
    passage: { text: 'The tide turns.' },
    options: [{ label: 'Wait' }, { label: 'Go' }],
    publish: [],
    remove: [],
    atHand: [],
  });
  assert.equal(sealed, false);
  assert.equal(writes(statements, 'update', 'story_attempt').length, 0);
  const texts = statements.map((s) => s.text);
  const locked = texts.findIndex((text) => text.includes('from "story" where'));
  const asked = texts.findIndex((text) => text.includes('text_scope'));
  assert.ok(locked >= 0 && locked < asked);
});

it('SP-291 a proposal seals a running attempt, and one already sealed stays so', async () => {
  const proposal = {
    passage: { text: 'The tide turns.' },
    options: [{ label: 'Wait' }, { label: 'Go' }],
    publish: [],
    remove: [],
    atHand: [],
  };
  const sealing: ExpectedStatement = {
    statement: 'update "story_attempt" set',
    values: ['sealed', ATTEMPT],
    answer: [],
  };
  const sealed = serviceOver({
    extra: [{ ...sealing, answer: [{ id: ATTEMPT }] }],
  });
  assert.equal(await sealed.service.seal(ATTEMPT, proposal), true);
  for (const [state, expected] of [
    ['sealed', true],
    ['failed', false],
  ] as const) {
    const { service } = serviceOver({ state, extra: [sealing] });
    assert.equal(await service.seal(ATTEMPT, proposal), expected);
  }
});

it('SP-248 SP-51 a submission is this execution’s when this execution sealed the attempt', async () => {
  for (const [given, expected] of [
    [{ state: 'sealed', boundTo: 'run-1', proposal: {} }, true],
    [{ state: 'published', boundTo: 'run-1', proposal: {} }, true],
    [{ state: 'sealed', boundTo: 'run-2', proposal: {} }, false],
    [{ state: 'running', boundTo: 'run-1' }, false],
    [{ state: 'none' }, false],
  ] as const) {
    const { service } = serviceOver(given);
    assert.equal(await service.hasSealed(running), expected, given.state);
  }
});

const turn = {
  turnCode: 'ok',
  tally: { toolCalls: 2, refusedCalls: 0 },
  refused: [],
  unrun: [],
} as const;

/** The tables of the rows a service locked for change, in order. */
const locked = (statements: readonly Statement[]) =>
  statements
    .filter(({ text }) => / for (no key )?update/.test(text))
    .map(({ text }) => /from "(\w+)"/.exec(text)?.[1]);

/** Publishes as `run-1` with a delivery that saves passage 1 once the operation is clear. */
async function publish(given: Case, fails?: Error) {
  const made = serviceOver({ state: 'sealed', boundTo: 'run-1', ...given });
  const deliver: Delivery = async (_tx, _row, requireDeliverable) => {
    if (fails !== undefined) {
      throw fails;
    }
    await requireDeliverable();
    made.done.push(['saved']);
    return 1;
  };
  const outcome = await made.service
    .publishSealed(ATTEMPT, 'run-1', deliver, turn)
    .catch((error: unknown) => error);
  const closed = made.usage
    .inputsOf('closeOperation')
    .map((close) => close.outcome);
  return { ...made, outcome, closed };
}

it('SP-80 SP-302 SP-176 SP-180 SP-224 a sealed attempt is saved and closed as delivered, then its readers and the host are told', async () => {
  const { outcome, done, closed, reports, statements, usage } = await publish(
    {},
  );
  // SP-176: the story before the attempt.
  assert.deepEqual(locked(statements), ['story', 'story_attempt']);
  assert.deepEqual(outcome, { state: 'published', passage: 1 });
  assert.deepEqual(closed, ['delivered']);
  // SP-302: the close is the only call that writes about money.
  assert.deepEqual(
    usage.calls.map(({ name }) => name),
    [
      'financeTransaction',
      'readDeliverability',
      'closeOperation',
      'findOperation',
    ],
  );
  assert.deepEqual(done, [
    ['saved'],
    ['announced', STORY],
    ['reported', 'published', undefined],
  ]);
  assert.equal(reports[0]?.toolCalls, 2);
});

it('SP-85 SP-224 when the participant may no longer play, the attempt is fenced, closed as failed and reported as cancelled', async () => {
  const { outcome, done, closed } = await publish({ mayPlay: false });
  assert.deepEqual(outcome, { state: 'fenced' });
  assert.deepEqual(closed, ['failed']);
  assert.deepEqual(done, [
    ['announced', STORY],
    ['reported', 'failed', 'cancelled'],
  ]);
});

it('SP-82 SP-224 a passage published before is answered and announced again, and reported no second time', async () => {
  const { outcome, done, closed } = await publish({
    state: 'published',
    publishedPassage: 7,
  });
  assert.deepEqual(outcome, {
    state: 'published',
    passage: 7,
    foundEnded: true,
  });
  assert.deepEqual(done, [['announced', STORY]]);
  assert.deepEqual(closed, []);
});

it('SP-80 an attempt that is not sealed or is gone is refused, and nobody is told', async () => {
  for (const given of [
    { state: 'running' },
    { gone: 'at once' as const },
    {
      gone: 'when locked' as const,
      extra: [
        {
          statement: 'select "story_id" from "story_attempt"',
          values: [ATTEMPT],
          answer: [{ story_id: STORY }],
        },
        {
          statement:
            /from "story_attempt" inner join "story_step" .* for update/,
          values: [ATTEMPT],
          answer: [],
        },
      ],
    },
  ]) {
    const { outcome, done } = await publish(given);
    assert.deepEqual(outcome, { state: 'refused' });
    assert.deepEqual(done, []);
  }
});

it('SP-80 SP-204 an erased story, or an operation another end closed, cancels the publication and tells nobody', async () => {
  const erased = await publish({}, new StoryErased(STORY));
  assert.deepEqual(erased.outcome, { state: 'cancelled' });
  const closed = await publish({
    tell: (usage) => {
      usage.answer('readDeliverability', { kind: 'closed' });
    },
  });
  assert.deepEqual(closed.outcome, { state: 'cancelled' });
  assert.deepEqual([...erased.done, ...closed.done], []);
  const late = await publish({
    tell: (usage) => {
      usage.answer('closeOperation', { kind: 'conflict' });
    },
  });
  assert.deepEqual(late.outcome, { state: 'cancelled' });
  assert.deepEqual(late.done, [['saved']]);
});

it('SP-80 SP-82 a publication that did not commit, or a delivery or fence that fails, is an error', async () => {
  const busy = await publish({
    tell: (usage) => {
      usage.answer('financeTransaction', { kind: 'refused', code: 'busy' });
    },
  });
  assert.ok(busy.outcome instanceof Error);
  assert.match(busy.outcome.message, /publication not committed: refused/);
  const broken = await publish({}, new Error('a defect'));
  assert.ok(broken.outcome instanceof Error);
  assert.match(broken.outcome.message, /a defect/);
  const unfenced = await publish({
    mayPlay: false,
    tell: (usage) => {
      usage.answer('closeOperation', { kind: 'conflict' });
    },
  });
  assert.ok(unfenced.outcome instanceof Error);
  assert.match(unfenced.outcome.message, /fenced close refused: conflict/);
});

const usageCall = (
  call: Pick<SeededAttempt, 'attemptId'> & Partial<SeededAttempt>,
): SeededAttempt => ({
  attemptKey: `key-${call.attemptId}`,
  amountMicrousd: 100n,
  ...call,
});

const calls = [
  usageCall({
    attemptId: 'a',
    state: 'settled',
    costUsd: '0.0015',
    measurements: { input_tokens: 100, output_tokens: 20 },
  }),
  usageCall({ attemptId: 'b', state: 'authorized' }),
  usageCall({ attemptId: 'c', state: 'released' }),
  usageCall({
    attemptId: 'd',
    state: 'settled',
    costUsd: '0.001',
    basis: 'estimated',
  }),
];

const unbound = {
  attemptId: ATTEMPT,
  operationId: OPERATION,
  executionRef: null,
};

it('SP-45 SP-176 SP-224 SP-227 a failed attempt is closed as failed and reported with its totals', async () => {
  const { service, reports, usage, statements } = serviceOver({
    state: 'admitted',
    calls: { attempts: calls },
  });
  assert.deepEqual(await service.fail(unbound, 'model_failure', turn), {
    reason: 'model_failure',
  });
  // SP-176: the story before the attempt.
  assert.deepEqual(locked(statements), ['story', 'story_attempt']);
  assert.deepEqual(
    usage.inputsOf('closeOperation').map((close) => close.outcome),
    ['failed'],
  );
  assert.deepEqual(reports, [
    {
      storyId: STORY,
      attemptId: ATTEMPT,
      stepKind: 'opening',
      mode: 'scripted',
      outcome: 'failed',
      reason: 'model_failure',
      modelCalls: 3,
      inputTokens: 100,
      outputTokens: 20,
      costUsd: 0.0025,
      costEstimatedCalls: 1,
      toolCalls: 2,
      refusedCalls: 0,
    },
  ]);
});

it('SP-180 a failed attempt is announced to its readers once it is recorded', async () => {
  const { service, done } = serviceOver({ state: 'admitted' });
  await service.fail(unbound, 'model_failure');
  assert.deepEqual(done[0], ['announced', STORY]);
});

it('SP-46 SP-224 a failure keeps the reason on record, and one already failed is not written again', async () => {
  const asked = serviceOver({ state: 'admitted', asked: NOW.toISOString() });
  assert.deepEqual(await asked.service.fail(unbound, 'deadline'), {
    reason: 'cancelled',
  });
  const failed = serviceOver({ state: 'failed', reason: 'cancelled' });
  assert.deepEqual(await failed.service.fail(unbound, 'deadline'), {
    reason: 'cancelled',
    foundEnded: true,
  });
  assert.equal(writes(failed.statements, 'update', 'story_attempt').length, 0);
});

it('SP-82 SP-224 a sealed, ended or missing attempt is neither failed nor reported', async () => {
  for (const given of [
    { state: 'sealed' },
    { state: 'published' },
    { state: 'fenced' },
    { gone: 'at once' as const },
  ]) {
    const { service, reports, statements } = serviceOver(given);
    assert.equal(await service.fail(unbound, 'deadline'), 'other');
    assert.deepEqual(reports, []);
    assert.equal(writes(statements, 'update', 'story_attempt').length, 0);
  }
});

it('SP-46 SP-180 SP-224 a failure that was not recorded throws, and tells nobody', async () => {
  const refused = serviceOver({ state: 'admitted', boundTo: 'other' });
  await assert.rejects(
    refused.service.fail(unbound, 'deadline'),
    /failed close refused: refused/,
  );
  const busy = serviceOver({
    state: 'admitted',
    tell: (usage) => {
      usage.answer('financeTransaction', { kind: 'refused', code: 'busy' });
    },
  });
  await assert.rejects(
    busy.service.fail(unbound, 'deadline'),
    /the failure was not recorded: refused/,
  );
  assert.deepEqual([...refused.done, ...busy.done], []);
});

const ended = {
  id: ATTEMPT,
  operation_id: OPERATION,
  execution_ref: 'workflow/run',
};

/** The read of the story's unfinished attempts that says who pays for an erasure. */
const unfinished = (
  answer: readonly { readonly operation_id: string }[],
  times?: number,
): ExpectedStatement => ({
  statement: 'select "operation_id" from "story_attempt" where',
  values: [STORY, 'admitted', 'running', 'sealed'],
  answer,
  ...(times === undefined ? { optional: true } : { times }),
});

/** Erases over an attempt the erasure fails; the story's own rows say it is already failed. */
function erasing(extra: readonly ExpectedStatement[] = []) {
  return serviceOver({
    state: 'failed',
    reason: 'cancelled',
    boundTo: ended.execution_ref,
    extra: [
      ...extra,
      {
        statement: "update story_attempt set state = 'failed'",
        values: [STORY],
        answer: [ended],
        optional: true,
      },
      unfinished([{ operation_id: OPERATION }]),
    ],
  });
}

/** A story's end whose content is erased by `eraseContent`, and whose Library by `eraseLibrary`. */
const endOf = (
  eraseContent: () => boolean,
  eraseLibrary: () => void = () => undefined,
) => ({
  eraseContent: () => Promise.resolve(eraseContent()),
  eraseLibrary: () => {
    eraseLibrary();
    return Promise.resolve();
  },
});

const endsAttempts = ({ text }: Statement) =>
  text.includes('update story_attempt');

it('SP-131 SP-224 erasing a story erases its content first, then closes the attempts it ends and reports them', async () => {
  const { service, statements, reports } = erasing();
  let before = -1;
  await service.failAllOfStory(
    STORY,
    endOf(() => {
      before = statements.filter(endsAttempts).length;
      return true;
    }),
  );
  assert.equal(before, 0);
  assert.ok(
    statements.some(
      (s) =>
        s.text.includes('from "model_call"') && s.values.includes(OPERATION),
    ),
  );
  assert.deepEqual(
    reports.map(({ outcome, reason }) => [outcome, reason]),
    [['failed', 'cancelled']],
  );
});

it('SP-176 SP-131 an erasure changes the attempts’ rows before it takes a Library’s lock, and Usage’s after', async () => {
  const { service, statements } = erasing();
  let changed = -1;
  let settled = true;
  await service.failAllOfStory(
    STORY,
    endOf(
      () => true,
      () => {
        changed = statements.filter(endsAttempts).length;
        settled = statements.some((s) => s.text.includes('from "model_call"'));
      },
    ),
  );
  assert.equal(changed, 2);
  assert.equal(settled, false);
});

it('SP-131 erasing a story that is gone touches no attempt', async () => {
  const { service, statements, reports } = erasing();
  await service.failAllOfStory(
    STORY,
    endOf(
      () => false,
      () => assert.fail('a story that is gone has no Library to erase'),
    ),
  );
  assert.ok(!statements.some(endsAttempts));
  assert.deepEqual(reports, []);
});

it('SP-472 SP-131 an erasure that meets an attempt opened since it looked begins again, and ends it once', async () => {
  const { service, statements, usage, reports } = erasing([
    unfinished([], 1),
    unfinished([{ operation_id: OPERATION }], 1),
  ]);
  let erased = 0;
  await service.failAllOfStory(
    STORY,
    endOf(() => {
      erased += 1;
      return true;
    }),
  );
  assert.equal(erased, 2);
  assert.deepEqual(
    statements
      .map(({ text }) => text)
      .filter((text) => ['begin', 'rollback', 'commit'].includes(text)),
    ['begin', 'rollback', 'begin', 'commit'],
  );
  assert.equal(usage.operation(OPERATION)?.outcome, 'failed');
  assert.equal(reports.length, 1);
});

it('SP-131 an attempt that cannot be closed refuses the erasure and reports nothing', async () => {
  const { service, reports } = erasing([
    {
      statement: 'from "model_call"',
      values: [OPERATION],
      answer: new Error('the calls are unreadable'),
    },
  ]);
  await assert.rejects(
    service.failAllOfStory(
      STORY,
      endOf(() => true),
    ),
  );
  assert.deepEqual(reports, []);
});

it('SP-115 SP-112 settling what an ended execution left open asks for its model calls and never for its tool effects', async () => {
  const { service, statements } = serviceOver({ boundTo: 'run-1' });
  await service.settleLostCalls({
    id: ATTEMPT,
    storyId: STORY,
    operationId: OPERATION,
    executionRef: 'run-1',
  });
  assert.ok(statements.some(({ text }) => text.includes('from "model_call"')));
  assert.ok(!statements.some(({ text }) => text.includes('agent_tool_call')));
});

it('SP-116 the unfinished attempts are listed with a limit and marked examined', async () => {
  const listing: ExpectedStatement = {
    statement: 'order by "story_attempt"."recovery_examined_at"',
    values: ['admitted', 'running', 'sealed', 5],
    answer: [],
  };
  const { service, statements } = serviceOver({ extra: [listing] });
  assert.deepEqual(await service.listUnfinished(5), []);
  await service.markExamined(ATTEMPT);
  assert.equal(writes(statements, 'update', 'story_attempt').length, 1);
});

it('SP-112 an unfinished attempt is described by its step and mode, and a gone one by nothing', async () => {
  const row = { id: ATTEMPT, operationId: OPERATION };
  assert.deepEqual(
    await serviceOver({ kind: 'continuation' }).service.describe(row),
    { storyId: STORY, kind: 'continuation', mode: 'scripted' },
  );
  assert.equal(
    await serviceOver({ gone: 'at once' }).service.describe(row),
    undefined,
  );
});

it('SP-115 a model call Usage has no attempt for is an error', async () => {
  const call = rowOf(modelCall, {
    operation_id: OPERATION,
    scope_id: STORY,
    ordinal: 1,
    reservation_key: 'key',
    state: 'authorized',
  });
  const { service } = serviceOver({
    boundTo: 'run-1',
    extra: [
      {
        statement: 'from "model_call" where "model_call"."operation_id" = $1',
        values: [OPERATION],
        answer: storedRows([call]),
      },
    ],
  });
  await assert.rejects(
    service.settleLostCalls({
      id: ATTEMPT,
      storyId: STORY,
      operationId: OPERATION,
      executionRef: 'run-1',
    }),
    /was not settled/,
  );
});

it('SP-257 SP-224 an end that is recorded already is not reported again', async () => {
  const failed = serviceOver({ state: 'failed', reason: 'model_failure' });
  await failed.service.fail(unbound, 'model_failure', turn);
  assert.deepEqual(failed.reports, []);
  const fenced = await publish({ state: 'fenced' });
  assert.deepEqual(fenced.outcome, { state: 'refused', foundEnded: true });
  assert.deepEqual(fenced.reports, []);
});

it('SP-361 SP-363 a setup step ends published as its setup, not as a passage', async () => {
  const { outcome, closed } = await publish({ kind: 'setup', setupNumber: 1 });
  assert.deepEqual(outcome, { state: 'published', setup: 1 });
  assert.deepEqual(closed, ['delivered']);
});
