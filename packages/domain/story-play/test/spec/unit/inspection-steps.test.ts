// Specification: what an inspected attempt spent is what Usage holds as settled for its operation
// (SP-140), and records whose text is gone say so. What the stored texts show is proved in
// inspection.integration.
import assert from 'node:assert/strict';
import { it } from 'node:test';
import type { SeededOperation } from '@offscreen/usage/testing';
import { storyAttempt, storyStep } from '../../../src/db/tables/progression.js';
import {
  storyToolCall,
  storyWorkspaceRevision,
} from '../../../src/db/tables/records.js';
import { createChangeHub } from '../../../src/inspection/change-hub.js';
import { createInspection } from '../../../src/inspection/inspection.js';
import { createPreviewHub } from '../../../src/inspection/preview-hub.js';
import {
  ATTEMPT,
  OPERATION,
  ROUTE,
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

/** The records of one step with one attempt, a failed one unless a case says otherwise. */
const recordsOf = (
  step: Partial<typeof storyStep.$inferSelect> = {},
  attempt: Partial<typeof storyAttempt.$inferSelect> = { state: 'failed' },
): Extra => [
  { statement: 'insert into "story_inspection_audit"', values: [USER, STORY] },
  {
    statement: 'from "story_step" where "story_step"."story_id" = $1',
    values: [STORY],
    answer: storedRows([
      rowOf(storyStep, {
        id: STEP,
        story_id: STORY,
        capture: {},
        published_passage: step.publishedPassage ?? null,
      }),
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
        ...attempt,
      }),
    ]),
  },
];

/** What is read once each attempt's expense is known. */
const rest: Extra = [
  { statement: 'from "model_call" inner join', values: [ATTEMPT] },
  { statement: 'from "story_tool_call"', values: [ATTEMPT] },
  { statement: 'from "story_workspace_revision"', values: [STEP] },
  {
    statement: 'from "story_passage" where "story_passage"."story_id" = $1',
    values: [STORY],
  },
];

const settledAt = (costUsd: string) => ({ state: 'settled', costUsd }) as const;

function stepsWith(
  operation?: Partial<SeededOperation>,
  recorded: Extra = [...recordsOf(), ...(operation === undefined ? [] : rest)],
) {
  const { db } = serverOf(
    {
      story_setting: [{ ...settingRow(), inspect: true }],
      story_member: [memberRow(true)],
    },
    recorded,
  );
  const config = {
    db,
    usage: storyUsage(operation).services,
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
    allocations: [{ ...ROUTE, capMicrousd: 500_000n }],
    attempts: [
      { ...ROUTE, attemptId: 'a', attemptKey: '1', ...settledAt('0.25') },
      { ...ROUTE, attemptId: 'b', attemptKey: '2', ...settledAt('0.05') },
      { ...ROUTE, attemptId: 'c', attemptKey: '3', amountMicrousd: 9n },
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

it('SP-140 a published attempt shows its call, tool call and files, and a text that is gone is never shown as an empty text that is there', async () => {
  const text = '00000000-0000-4000-8000-0000000000d1';
  const steps = await stepsWith({}, [
    ...recordsOf(
      { publishedPassage: 1 },
      {
        state: 'published',
        proposal: { publish: [{ path: 'places/quay.md' }] },
      },
    ),
    {
      statement: 'from "model_call" inner join',
      values: [ATTEMPT],
      answer: [
        { attemptId: ATTEMPT, input_text_id: text, result_text_id: null },
        { attemptId: ATTEMPT, input_text_id: text, result_text_id: text },
      ],
    },
    {
      statement: 'from "story_tool_call"',
      values: [ATTEMPT],
      answer: storedRows([
        rowOf(storyToolCall, {
          attempt_id: ATTEMPT,
          tool: 'write_file',
          state: 'applied',
        }),
      ]),
    },
    {
      statement: 'from "story_workspace_revision"',
      values: [STEP],
      answer: storedRows([
        rowOf(storyWorkspaceRevision, {
          step_id: STEP,
          path: 'draft.md',
          revision: 1,
          text_id: null,
        }),
        rowOf(storyWorkspaceRevision, {
          step_id: STEP,
          path: 'draft.md',
          revision: 2,
          text_id: text,
        }),
      ]),
    },
    {
      statement: 'from "story_passage" where "story_passage"."story_id" = $1',
      values: [STORY],
      answer: [{ number: 1, library_edition: 5 }],
    },
    { statement: 'from stored_text', values: [STORY], answer: [] },
  ]);
  assert.ok(!('refused' in steps));
  const [step] = steps;
  assert.ok(step);
  assert.equal(step.passage, 1);
  const [attempt] = step.attempts;
  assert.ok(attempt);
  assert.deepEqual(attempt.published, [{ path: 'places/quay.md', version: 5 }]);
  assert.deepEqual(attempt.calls, [
    {
      input: '',
      inputContent: 'corrupt',
      output: null,
      outputContent: null,
    },
    {
      input: '',
      inputContent: 'corrupt',
      output: '',
      outputContent: 'corrupt',
    },
  ]);
  assert.deepEqual(attempt.toolCalls, [
    { name: 'write_file', state: 'applied' },
  ]);
  assert.deepEqual(
    step.workspace.map(({ revision, content }) => [revision, content]),
    [
      [1, 'present'],
      [2, 'corrupt'],
    ],
  );
});

it('SP-141 a read that cannot be audited is denied, and shows nothing', async () => {
  const steps = await stepsWith({}, [
    {
      statement: 'insert into "story_inspection_audit"',
      answer: new Error('the audit is down'),
    },
  ]);
  assert.deepEqual(steps, { refused: 'not_found' });
});

it('SP-140 an attempt that has not run says its calls are not there to be recorded yet', async () => {
  const steps = await stepsWith({}, [
    ...recordsOf({}, { state: 'admitted' }),
    ...rest,
  ]);
  assert.ok(!('refused' in steps));
  assert.deepEqual(steps[0]?.attempts[0]?.coverage, {
    calls: 'not applicable',
    toolCalls: 'not applicable',
  });
});

it('SP-140 a release has no inspection at all', () => {
  const { db, statements } = serverOf({}, []);
  const inspection = createInspection({
    db,
    usage: storyUsage().services,
    deployment: 'release',
    allowlist: [USER],
    previews: createPreviewHub(),
    changes: createChangeHub(),
  });
  assert.equal(inspection, null);
  assert.equal(statements.length, 0);
});
