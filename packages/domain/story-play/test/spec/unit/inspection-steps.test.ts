// Specification: what an inspected attempt spent is what Usage holds as settled for its operation
// (SP-140). What a step's other records show is proved in inspection.integration.
import assert from 'node:assert/strict';
import { it } from 'node:test';
import type { SeededOperation } from '@offscreen/usage/testing';
import { storyAttempt, storyStep } from '../../../src/db/tables/progression.js';
import { createChangeHub } from '../../../src/inspection/change-hub.js';
import { createInspection } from '../../../src/inspection/inspection.js';
import { createPreviewHub } from '../../../src/inspection/preview-hub.js';
import {
  ATTEMPT,
  OPERATION,
  STORY,
  USER,
  memberRow,
  rowOf,
  serverOf,
  settingRow,
  storyUsage,
  type Extra,
} from './illustration-fixtures.js';
import { storedRows } from '@offscreen/db/testing';

const STEP = '00000000-0000-4000-8000-0000000000c1';

/** The records of one step with one failed attempt, which has no call, tool call or file. */
const records: Extra = [
  { statement: 'insert into "story_inspection_audit"', values: [USER, STORY] },
  {
    statement: 'from "story_step" where "story_step"."story_id" = $1',
    values: [STORY],
    answer: storedRows([
      rowOf(storyStep, { id: STEP, story_id: STORY, capture: {} }),
    ]),
  },
  {
    statement: 'from "story_attempt" where "story_attempt"."step_id" in ($1)',
    values: [STEP],
    answer: storedRows([
      rowOf(storyAttempt, {
        id: ATTEMPT,
        step_id: STEP,
        operation_id: OPERATION,
        state: 'failed',
      }),
    ]),
  },
  { statement: 'from "model_call" inner join', values: [ATTEMPT] },
  { statement: 'from "story_tool_call"', values: [ATTEMPT] },
  { statement: 'from "story_workspace_revision"', values: [STEP] },
  {
    statement: 'from "story_passage" where "story_passage"."story_id" = $1',
    values: [STORY],
  },
];

function stepsWith(operation?: Partial<SeededOperation>) {
  const { db } = serverOf(
    {
      story_setting: [{ ...settingRow(), inspect: true }],
      story_member: [memberRow(true)],
    },
    records,
  );
  const config = {
    db,
    usage: storyUsage(operation).operations,
    deployment: 'development' as const,
    allowlist: [USER],
    previews: createPreviewHub(),
    changes: createChangeHub(),
  };
  const inspection = createInspection(config);
  assert.ok(inspection);
  return inspection.listSteps({ userId: USER }, STORY);
}

it('SP-140 an attempt’s expense is what its operation has settled, without what it still holds', async () => {
  const steps = await stepsWith({
    attempts: [
      { attemptId: 'a', attemptKey: '1', state: 'settled', costUsd: '0.25' },
      { attemptId: 'b', attemptKey: '2', state: 'settled', costUsd: '0.05' },
      {
        attemptId: 'c',
        attemptKey: '3',
        state: 'reserved',
        amountMicrousd: 9n,
      },
    ],
  });
  assert.ok(!('refused' in steps));
  assert.deepEqual(
    steps[0]?.attempts.map(({ attemptId, expense }) => [attemptId, expense]),
    [[ATTEMPT, '300000']],
  );
});

it('SP-140 an attempt whose operation Usage does not hold is an error, never an expense of nothing', async () => {
  await assert.rejects(stepsWith(), /has no Usage operation/);
});
