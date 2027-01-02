// Specification: the erasure of a story for a process that has only the database (SP-492).
import assert from 'node:assert/strict';
import { it } from 'vitest';
import { createStoryErasure } from '../../src/worker/index.js';
import { storyAttempt } from '../../src/db/tables/progression.table.js';
import { quietLogger } from '../fixtures/illustration-config.js';
import { openAccounts } from '../fixtures/open-accounts.js';
import {
  ATTEMPT,
  OPERATION,
  STORY,
  rowOf,
  serverOf,
  storyRow,
  storyUsage,
} from '../fixtures/illustration-fixtures.js';

const ended = {
  id: ATTEMPT,
  operation_id: OPERATION,
  execution_ref: 'workflow/run',
};

const attempt = rowOf(storyAttempt, {
  id: ATTEMPT,
  story_id: STORY,
  state: 'failed',
  failure_reason: 'cancelled',
});

it('SP-492 SP-131 erases what the story holds and closes the operation of an attempt it ends, with no configuration of writing', async () => {
  const { db, statements } = serverOf(
    { story: [storyRow()], story_attempt: [attempt] },
    [
      {
        statement: "update story_attempt set state = 'failed'",
        values: [STORY],
        answer: [ended],
      },
      {
        statement: 'select "operation_id" from "story_attempt" where',
        values: [STORY],
        answer: [{ operation_id: ended.operation_id }],
      },
    ],
  );
  const usage = storyUsage({ execution: ended.execution_ref });
  const erasure = createStoryErasure(
    { db, logger: quietLogger, closures: openAccounts },
    usage.services,
  );

  await erasure.erase(STORY);

  assert.ok(
    statements.some((s) =>
      s.text.includes("update story_passage set title = ''"),
    ),
  );
  assert.equal(usage.operation(OPERATION)?.outcome, 'failed');
});
