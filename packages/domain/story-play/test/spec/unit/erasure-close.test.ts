// Specification: erasure closes what it ends (SP-130, SP-131). The attempts it fails directly have
// their open calls settled (SP-115) and their operations closed; a running one is asked to cancel.
import assert from 'node:assert/strict';
import { it } from 'node:test';
import { modelCall } from '@offscreen/model-execution/db';
import {
  usageAllocation,
  usageAttempt,
  usageOperation,
} from '@offscreen/usage/db';
import { storyAttempt } from '../../../src/db/tables/progression.js';
import { eraseStory } from '../../../src/progress/erase-story.js';
import { configOver } from './illustration-config.js';
import {
  STORY,
  rowOf,
  serverOf,
  writes,
  type Tables,
} from './illustration-fixtures.js';

const ATTEMPT = '00000000-0000-4000-8000-0000000000b1';
const OPERATION = '00000000-0000-4000-8000-0000000000b2';
const PAID = '00000000-0000-4000-8000-0000000000b3';
const ACCOUNT = '00000000-0000-4000-8000-0000000000b4';
const EXECUTION = 'run-1';
const route = { source: 'story', provider: 'scripted', item: 'model' };

function tablesOf(
  execution: string | null,
  calls: readonly Record<string, unknown>[],
): Tables {
  return {
    story: [{ id: STORY }],
    story_illustration: [],
    story_attempt: [
      rowOf(storyAttempt, {
        id: ATTEMPT,
        state: 'failed',
        failure_reason: 'cancelled',
      }),
    ],
    model_call: calls,
    usage_operation: [
      rowOf(usageOperation, {
        id: OPERATION,
        account_id: ACCOUNT,
        mode: 'scripted',
        opened_day: '2026-06-01',
        execution,
      }),
    ],
    usage_attempt: [
      rowOf(usageAttempt, {
        id: PAID,
        operation_id: OPERATION,
        ...route,
        state: 'authorized',
        amount_microusd: '24000',
      }),
    ],
    usage_allocation: [
      rowOf(usageAllocation, {
        operation_id: OPERATION,
        ...route,
        cap_microusd: '200000',
        settled_microusd: '0',
        reserved_microusd: '24000',
      }),
    ],
  };
}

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
  failing: (text: string) => Error | undefined = () => undefined,
) {
  const { db, statements } = serverOf(
    tablesOf(execution, calls),
    ({ text }) => {
      const failure = failing(text);
      if (failure !== undefined) {
        return failure;
      }
      if (text.includes("set state = 'failed'")) {
        return [
          {
            id: ATTEMPT,
            operation_id: OPERATION,
            execution_ref: execution,
          },
        ];
      }
      // releaseReserved: nothing was still reserved.
      return text.startsWith('update "usage_attempt"') &&
        text.includes('"usage_attempt"."state" = $')
        ? []
        : undefined;
    },
  );
  const notified: string[] = [];
  const { config } = configOver(db, {
    notify: (id) => {
      notified.push(id);
    },
  });
  const again = () => eraseStory(config, STORY);
  return { statements, notified, again, done: again() };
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

const closes = (statements: Parameters<typeof writes>[0]) =>
  writes(statements, 'update', 'usage_operation');

it('SP-131: a running attempt is asked to cancel, and one failed directly has its operation closed as failed', async () => {
  const { statements, notified } = await erased(null);
  assert.ok(
    statements.some((s) => s.text.includes('set cancel_requested_at = now()')),
  );
  assert.equal(closes(statements).length, 1);
  assert.ok(closes(statements)[0]?.values.includes('failed'));
  // Never bound to an execution: there are no calls to settle.
  assert.equal(
    statements.filter((s) => s.text.includes('from "model_call"')).length,
    0,
  );
  assert.deepEqual(notified, [STORY]);
});

it('SP-115, SP-131: a call the ended attempt left open is settled at its reservation before the operation closes', async () => {
  const { statements } = await erased(EXECUTION, [openCall(STORY)]);
  const settled = statements.findIndex(
    (s) =>
      s.text.startsWith('update "usage_attempt" set "state"') &&
      s.values.includes('settled'),
  );
  assert.ok(settled >= 0);
  assert.ok(statements[settled]?.values.includes('estimated'));
  assert.ok(statements[settled]?.values.includes('0.024'));
  const closed = statements.findIndex((s) =>
    s.text.startsWith('update "usage_operation"'),
  );
  assert.ok(settled < closed);
  assert.equal(writes(statements, 'update', 'model_call').length, 1);
});

const failureAt = (start: string, code: string) => (text: string) =>
  text.includes(start)
    ? Object.assign(new Error('the server refused'), {
        code,
        severity: 'ERROR',
      })
    : undefined;

it('SP-131: a busy or failed close erases nothing and leaves the attempt open, and a second erase closes it', async () => {
  for (const fail of [
    failureAt('pg_advisory_xact_lock', '55P03'),
    failureAt('update "usage_operation"', '40001'),
  ]) {
    let failing = true;
    const first = eraseOver(EXECUTION, [openCall(STORY)], (text) =>
      failing ? fail(text) : undefined,
    );
    await assert.rejects(first.done);
    // One transaction holds the erasure and the close: nothing of it is committed.
    assert.equal(issued(first.statements, 'commit'), 0);
    assert.equal(issued(first.statements, 'rollback'), 1);
    assert.deepEqual(first.notified, []);

    failing = false;
    await first.again();
    assert.equal(issued(first.statements, 'commit'), 1);
    assert.equal(closes(first.statements).length >= 1, true);
    assert.deepEqual(first.notified, [STORY]);
  }
});
