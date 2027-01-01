// Specification: erasure closes what it ends (SP-130, SP-131). The attempts it fails directly have
// their open calls settled (SP-115) and their operations closed; a running one is asked to cancel.
import assert from 'node:assert/strict';
import { it } from 'vitest';
import { createStoryPlay } from '../../src/story-play.module.js';
import { modelCall } from '@offscreen/model-execution/db';
import type { FakeUsage } from '@offscreen/usage/testing';
import { storyAttempt } from '../../src/db/tables/progression.table.js';
import { configOver } from '../fixtures/illustration-config.js';
import {
  ATTEMPT,
  OPERATION,
  PAID,
  ROUTE,
  STORY,
  rowOf,
  serverOf,
  storyRow,
  storyUsage,
  writes,
} from '../fixtures/illustration-fixtures.js';

const EXECUTION = 'run-1';

/** Usage with the ended attempt's operation, and its one call still authorized. */
const paid = (execution: string | null) =>
  storyUsage({
    execution,
    attempts: [
      {
        ...ROUTE,
        attemptId: PAID,
        attemptKey: 'call-0',
        state: 'authorized',
        amountMicrousd: 24_000n,
      },
    ],
  });

const openCall = (scopeId: string) =>
  rowOf(modelCall, {
    id: 'call-1',
    operation_id: OPERATION,
    scope_id: scopeId,
    ordinal: 0,
    reservation_key: 'call-0',
    state: 'authorized',
  });

function eraseOver(
  execution: string | null,
  calls: readonly Record<string, unknown>[] = [],
  tell: (usage: FakeUsage) => void = () => undefined,
) {
  const attempt = rowOf(storyAttempt, {
    id: ATTEMPT,
    story_id: STORY,
    state: 'failed',
    failure_reason: 'cancelled',
  });
  const { db, statements } = serverOf(
    { story: [storyRow()], story_attempt: [attempt], model_call: calls },
    [
      {
        statement: "update story_attempt set state = 'failed'",
        values: [STORY],
        answer: [
          { id: ATTEMPT, operation_id: OPERATION, execution_ref: execution },
        ],
      },
      {
        statement: 'select "operation_id" from "story_attempt" where',
        values: [STORY],
        answer: [{ operation_id: OPERATION }],
      },
    ],
  );
  const notified: string[] = [];
  const usage = paid(execution);
  tell(usage);
  const { config } = configOver(db, {
    usage,
    notify: (id) => {
      notified.push(id);
    },
  });
  const again = () => createStoryPlay(config).erasure.erase(STORY);
  const closedAs = () => usage.operation(OPERATION)?.outcome;
  return { statements, notified, usage, closedAs, again, done: again() };
}

async function erased(
  execution: string | null,
  calls: readonly Record<string, unknown>[] = [],
) {
  const run = eraseOver(execution, calls);
  await run.done;
  return run;
}

const issued = (
  statements: readonly { readonly text: string }[],
  word: string,
) => statements.filter((s) => s.text.startsWith(word)).length;

it('SP-131: a running attempt is asked to cancel, and one failed directly has its operation closed as failed', async () => {
  const { statements, notified, closedAs } = await erased(null);
  assert.ok(
    statements.some((s) => s.text.includes('set cancel_requested_at = now()')),
  );
  assert.equal(closedAs(), 'failed');
  // Never bound to an execution: there are no calls to settle.
  assert.equal(
    statements.filter((s) => s.text.includes('from "model_call"')).length,
    0,
  );
  assert.deepEqual(notified, [STORY]);
});

it('SP-115, SP-131: a call the ended attempt left open is settled at its reservation before the operation closes', async () => {
  const { statements, usage, closedAs } = await erased(EXECUTION, [
    openCall(STORY),
  ]);
  assert.deepEqual(usage.inputsOf('settleAttempt'), [
    {
      attemptId: PAID,
      outcome: {
        costUsd: '0.024000000000',
        basis: 'estimated',
        effectId: null,
      },
    },
  ]);
  const asked = usage.calls.map(({ name }) => name);
  assert.ok(asked.indexOf('settleAttempt') < asked.indexOf('closeOperation'));
  assert.equal(closedAs(), 'failed');
  assert.equal(writes(statements, 'update', 'model_call').length, 1);
});

it('SP-131: a busy or failed close erases nothing and leaves the attempt open, and a second erase closes it', async () => {
  const serverError = Object.assign(new Error('the server refused'), {
    code: '40001',
    severity: 'ERROR',
  });
  for (const [tell, begun] of [
    [
      (usage: FakeUsage) => {
        usage.answer(
          'financeTransaction',
          { kind: 'refused', code: 'busy' },
          1,
        );
      },
      0,
    ],
    [
      (usage: FakeUsage) => {
        usage.answer('closeOperation', serverError, 1);
      },
      1,
    ],
  ] as const) {
    const first = eraseOver(EXECUTION, [openCall(STORY)], tell);
    await assert.rejects(first.done);
    // One transaction holds the erasure and the close: nothing of it is committed.
    assert.equal(issued(first.statements, 'commit'), 0);
    assert.equal(issued(first.statements, 'rollback'), begun);
    assert.equal(first.closedAs(), null);
    assert.deepEqual(first.notified, []);

    await first.again();
    assert.equal(issued(first.statements, 'commit'), 1);
    assert.equal(first.closedAs(), 'failed');
    assert.deepEqual(first.notified, [STORY]);
  }
});
