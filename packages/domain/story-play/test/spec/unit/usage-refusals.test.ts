// Specification: what each Usage refusal means to a participant (SP-36).
import assert from 'node:assert/strict';
import { it } from 'node:test';
import { storedRows } from '@offscreen/db/testing';
import { usageAccount, usageFreezeChange } from '@offscreen/usage/db';
import { financeTransaction } from '@offscreen/usage/composition';
import {
  admitAttempt,
  requireAdmissible,
  requireModeOffered,
} from '../../../src/commands/admit.js';
import { configOver } from './illustration-config.js';
import {
  ACCOUNT,
  OPERATION,
  STORY,
  USER,
  operationRow,
  rowOf,
  serverOf,
  writes,
  type Tables,
} from './illustration-fixtures.js';

const step = { kind: 'continuation', mode: 'scripted' } as const;

/** The refusal admitting a step meets over these Usage rows, and whether anything was opened. */
async function refusalOver(
  tables: Tables,
  frozen: boolean,
  { userId = USER, cap = 1n } = {},
) {
  const change = rowOf(usageFreezeChange, { version: 1, frozen });
  const { db, statements } = serverOf(
    { ...tables, usage_freeze_change: [change] },
    [
      {
        statement: 'clock_timestamp()',
        answer: [{ at: '2026-06-01T12:00:00.000Z' }],
        optional: true,
      },
      {
        statement:
          'from "usage_operation" where "usage_operation"."task_key" =',
        answer: storedRows(tables.usage_operation ?? []),
        optional: true,
      },
    ],
  );
  const { config } = configOver(db);
  const refused: unknown = await financeTransaction(db, (tx, fin) =>
    admitAttempt(
      { tx, fin, config, actor: { userId } },
      { ...step, stepId: STORY, storyId: STORY, number: 1, cap },
    ),
  ).then(
    () => undefined,
    (error: unknown) => error,
  );
  assert.equal(writes(statements, 'insert into', 'story_attempt').length, 0);
  assert.equal(writes(statements, 'insert into', 'usage_operation').length, 0);
  return refused;
}

it('SP-36: a payer Usage does not know is writing_unavailable', async () => {
  const refused = await refusalOver({ usage_account: [] }, false);
  assert.match(JSON.stringify(refused), /writing_unavailable/);
});

it('SP-36: a freeze is writing_paused, apart from an allowance used up', async () => {
  const account = rowOf(usageAccount, { id: ACCOUNT, user_id: USER });
  const refused = await refusalOver({ usage_account: [account] }, true);
  assert.match(JSON.stringify(refused), /writing_paused/);
});

it('SP-36: any other answer of Usage is a defect, never a refusal to the participant', async () => {
  const account = rowOf(usageAccount, { id: ACCOUNT, user_id: USER });
  const held = { usage_account: [account] };
  const operation = operationRow({ id: OPERATION });
  const cases = [
    await refusalOver(held, false, { userId: '' }),
    await refusalOver(held, false, { cap: -1n }),
    await refusalOver({ ...held, usage_operation: [operation] }, false),
  ];
  for (const error of cases) {
    assert.ok(error instanceof Error);
    assert.match(error.message, /^(Usage refused|unexpected operation)/);
  }
});

it('SP-122, SP-36: a mode not configured is not offered and a maximum below the cap is refused', () => {
  const { config } = configOver(serverOf({}).db);
  const cap = config.policy.continuation.scripted.cap;
  assert.doesNotThrow(() => {
    requireModeOffered(config, 'scripted');
  });
  assert.throws(() => {
    requireModeOffered({ ...config, modes: [] }, 'live');
  });
  assert.throws(() => {
    requireModeOffered({ ...config, modes: [] }, 'scripted');
  });
  assert.equal(
    requireAdmissible(config, { ...step, maximum: cap }),
    BigInt(cap),
  );
  assert.throws(() =>
    requireAdmissible(config, {
      ...step,
      maximum: String(BigInt(cap) - 1n),
    }),
  );
});
