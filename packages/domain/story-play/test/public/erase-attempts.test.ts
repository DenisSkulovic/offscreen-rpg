// Specification: erasing a story closes the attempts it ends (SP-131).
import assert from 'node:assert/strict';
import { it } from 'vitest';
import { createStoryPlay } from '../../src/story-play.module.js';
import { storyAttempt } from '../../src/db/tables/progression.table.js';
import { configOver } from '../fixtures/illustration-config.js';
import {
  ATTEMPT,
  OPERATION,
  STORY,
  rowOf,
  serverOf,
  storyRow,
  storyUsage,
  type Extra,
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

async function eraseOver(extra: Extra) {
  const { db, statements } = serverOf(
    { story: [storyRow()], story_attempt: [attempt] },
    [
      ...extra,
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
  const notified: string[] = [];
  const { config } = configOver(db, {
    usage: storyUsage({ execution: ended.execution_ref }),
    notify: (id) => {
      notified.push(id);
      return Promise.resolve();
    },
  });
  const failure: unknown = await createStoryPlay(config)
    .erasure.erase(STORY)
    .then(
      () => undefined,
      (error: unknown) => error,
    );
  return { statements, notified, failure };
}

it('SP-131: erasure settles the calls an ended attempt left open', async () => {
  const { statements, notified } = await eraseOver([]);
  assert.ok(
    statements.some(
      (s) =>
        s.text.includes('from "model_call"') &&
        s.values.includes(ended.operation_id),
    ),
  );
  assert.deepEqual(notified, [STORY]);
});

it('SP-131: an attempt that cannot be closed refuses the erasure and announces nothing', async () => {
  const { notified, failure } = await eraseOver([
    {
      statement: 'from "model_call"',
      values: [OPERATION],
      answer: new Error('the calls are unreadable'),
    },
  ]);
  assert.ok(failure instanceof Error);
  assert.deepEqual(notified, []);
});
