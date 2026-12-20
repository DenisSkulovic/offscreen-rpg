// Specification: a job is submitted at most once, after a fresh check under the story's lock;
// whatever is not provably unsent keeps its hold (SP-214, SP-215, SP-220).
import assert from 'node:assert/strict';
import { it } from 'node:test';
import type { Statement } from '@offscreen/db/testing';
import type { ImageGenerator } from '@offscreen/images';
import { submitStep } from '../../../src/illustrations/send.js';
import {
  NOW,
  depsOf,
  generatorWith,
  illustrationOf,
  inActivity,
  passageOf,
  serverOf,
  usageTables,
  writes,
  type Tables,
} from './illustration-fixtures.js';
import type { IllustrationRow } from '../../../src/illustrations/job.js';

interface Options {
  row?: Partial<IllustrationRow>;
  script?: Parameters<typeof generatorWith>[0];
  tables?: (tables: Tables) => Tables;
  attempt?: 'reserved' | 'authorized';
  erased?: boolean;
  erasedText?: boolean;
  /** The passage is there for the prompt but gone when the gate looks. */
  passageGoneAtGate?: boolean;
  now?: Date;
  generator?: (base: ImageGenerator) => ImageGenerator | undefined;
}

const erasedOrGone = (options: Options, s: Statement) => {
  if (options.erased && s.text.includes('from text_scope')) {
    return [{ erased: true }];
  }
  return options.passageGoneAtGate && s.text.startsWith('select "number"')
    ? []
    : undefined;
};

/** One submission step against one state of Usage and the story; the sends it made are counted. */
async function step(options: Options = {}) {
  const base = generatorWith(options.script);
  const sent = { count: 0 };
  const counting: ImageGenerator = {
    ...base,
    submit: (job, submitOptions) => {
      sent.count += 1;
      return base.submit(job, submitOptions);
    },
  };
  const generator = options.generator ? options.generator(counting) : counting;
  const { tables: story, extra } = await passageOf(
    'The fox crossed the river.',
    {
      erased: options.erasedText,
    },
  );
  const tables = (options.tables ?? ((t) => t))({
    ...usageTables(options.attempt ?? 'authorized', base),
    ...story,
  });
  const { db, statements } = serverOf(
    tables,
    (s) => erasedOrGone(options, s) ?? extra(s),
  );
  const deps = { ...depsOf(db, generator), clock: () => options.now ?? NOW };
  const row = illustrationOf(options.row);
  const next = await inActivity(() => submitStep(deps, row));
  const failed = writes(statements, 'update', 'story_illustration').find(
    (s) => s.values[0] === 'failed',
  );
  return {
    next,
    statements,
    sent: sent.count,
    failure: failed?.values[1],
    failed,
  };
}

const submissionsSet = (
  statements: Parameters<typeof writes>[0],
  value: string,
) =>
  writes(statements, 'update', 'story_illustration').filter(
    (s) => s.values[0] === value,
  );
/** The attempts Usage released one by one; closing the operation also releases what is only reserved. */
const attemptsWritten = (
  statements: Parameters<typeof writes>[0],
  state: string,
) =>
  writes(statements, 'update', 'usage_attempt').filter(
    (s) => s.values[0] === state && s.text.includes('"usage_attempt"."id" ='),
  );
const reports = (statements: Parameters<typeof writes>[0]) =>
  writes(statements, 'insert into', 'usage_settlement');

it('SP-214: the job is sent once after the transition to sending is committed, and its request id is recorded at once', async () => {
  const { next, statements, sent } = await step();
  assert.equal(sent, 1);
  assert.equal(next.next, 'poll');
  assert.equal(submissionsSet(statements, 'sending').length, 1);
  const accepted = writes(statements, 'update', 'story_illustration').find(
    (s) => s.values[0] === 'accepted',
  );
  assert.match(String(accepted?.values[1]), /^scripted-/u);
  assert.equal(reports(statements)[0]?.values[2], 'unknown');
  assert.equal(reports(statements)[0]?.values[3], accepted?.values[1]);
  const sendingAt = statements.findIndex((s) => s.values[0] === 'sending');
  const acceptedAt = statements.findIndex((s) => s.values[0] === 'accepted');
  assert.ok(sendingAt >= 0 && sendingAt < acceptedAt);
});

it('SP-214: a poll step carries the polling interval and the job deadline from the record', async () => {
  const { next } = await step();
  assert.deepEqual(next, {
    next: 'poll',
    pollMs: 2_000,
    untilMs: NOW.getTime() + 600_000,
  });
});

it('SP-215: a restarted workflow never submits a second job: an accepted job is only polled', async () => {
  const { next, sent, statements } = await step({
    row: { submission: 'accepted', requestId: 'req-1' },
  });
  assert.equal(next.next, 'poll');
  assert.equal(sent, 0);
  assert.equal(writes(statements, 'update', 'story_illustration').length, 0);
});

it('SP-215: a submission already begun or unknown is never sent again: the hold stays and the illustration fails', async () => {
  for (const submission of ['sending', 'unknown'] as const) {
    const { next, sent, failure, statements } = await step({
      row: { submission },
    });
    assert.equal(sent, 0);
    assert.equal(next.next, 'end');
    assert.equal(failure, 'submission_unknown');
    assert.equal(reports(statements)[0]?.values[2], 'unknown');
    assert.equal(attemptsWritten(statements, 'released').length, 0);
  }
});

it('SP-215: a transition another run already made is not sent again', async () => {
  const { sent, failure } = await step({
    tables: (t) => ({ ...t, story_illustration: [] }),
  });
  assert.equal(sent, 0);
  assert.equal(failure, 'submission_unknown');
});

it('SP-215: a submission with an unknown outcome keeps the hold and fails, with the request id when it is known', async () => {
  const lost = await step({ script: { submit: 'lost' } });
  assert.equal(lost.sent, 1);
  assert.equal(lost.failure, 'submission_unknown');
  assert.equal(lost.failed?.values[2], 'unknown');
  assert.equal(reports(lost.statements)[0]?.values[2], 'unknown');
  assert.equal(attemptsWritten(lost.statements, 'released').length, 0);

  const withId = await step({ script: { submit: 'lost_with_id' } });
  assert.match(String(withId.failed?.values[3]), /^scripted-/u);
  assert.equal(
    reports(withId.statements)[0]?.values[3],
    withId.failed?.values[3],
  );
});

it('SP-215: a job proven unsent is released and the illustration fails', async () => {
  const { next, failure, statements, failed } = await step({
    generator: (g) => ({
      ...g,
      submit: () => Promise.resolve({ kind: 'not_sent', reason: 'aborted' }),
    }),
  });
  assert.equal(next.next, 'end');
  assert.equal(failure, 'not_sent');
  assert.equal(failed?.values[2], 'not_sent');
  assert.equal(attemptsWritten(statements, 'released').length, 1);
  assert.equal(reports(statements).length, 0);
});

it('SP-215: a job with no authorized attempt is not sent and fails holding what is held', async () => {
  const { sent, failure, statements } = await step({ attempt: 'reserved' });
  assert.equal(sent, 0);
  assert.equal(failure, 'no_attempt');
  assert.equal(attemptsWritten(statements, 'released').length, 0);
});

it('SP-214, SP-215: a story with no generator, an unreadable prompt or a different quote releases the attempt unsent', async () => {
  const noGenerator = await step({ generator: () => undefined });
  assert.equal(noGenerator.failure, 'no_generator');
  const noPrompt = await step({ erasedText: true });
  assert.equal(noPrompt.failure, 'prompt_unavailable');
  const quoted = await step({
    tables: (t) => ({
      ...t,
      usage_attempt:
        t.usage_attempt?.map((a) => ({ ...a, amount_microusd: '1' })) ?? [],
    }),
  });
  assert.equal(quoted.failure, 'prompt_unavailable');
  for (const unsent of [noGenerator, noPrompt, quoted]) {
    assert.equal(unsent.sent, 0);
    assert.equal(attemptsWritten(unsent.statements, 'released').length, 1);
  }
});

it('SP-214: a requester who lost play capability, an erased story or a missing passage is refused at the gate and nothing is sent', async () => {
  const lost = await step({
    tables: (t) => ({
      ...t,
      story_member: [
        { id: 'm', can_admin: false, can_read: true, can_play: false },
      ],
    }),
  });
  const erased = await step({ erased: true });
  const missing = await step({ passageGoneAtGate: true });
  assert.deepEqual(
    [lost.failure, erased.failure, missing.failure],
    ['not_allowed', 'story_erased', 'passage_missing'],
  );
  for (const refused of [lost, erased, missing]) {
    assert.equal(refused.sent, 0);
    assert.equal(refused.failed?.values[2], 'not_sent');
    assert.equal(attemptsWritten(refused.statements, 'released').length, 1);
  }
});

it('SP-220: a job is not sent with less than the send margin left: the attempt is released as not sent and the illustration fails as deadline', async () => {
  const late = await step({ now: new Date(NOW.getTime() + 8 * 60_000 + 1) });
  assert.equal(late.sent, 0);
  assert.equal(late.failure, 'deadline');
  assert.equal(attemptsWritten(late.statements, 'released').length, 1);
  const inTime = await step({ now: new Date(NOW.getTime() + 8 * 60_000) });
  assert.equal(inTime.sent, 1);
});

it('SP-214: an illustration that is no longer pending ends the workflow without writing', async () => {
  const { next, statements, sent } = await step({ row: { state: 'shown' } });
  assert.equal(next.next, 'end');
  assert.equal(sent, 0);
  assert.equal(statements.length, 0);
});
