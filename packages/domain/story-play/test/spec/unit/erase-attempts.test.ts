// Specification: erasing a story closes the attempts it ends (SP-131).
import assert from 'node:assert/strict';
import { it } from 'node:test';
import { eraseStory } from '../../../src/progress/erase-story.js';
import { configOver } from './illustration-config.js';
import { STORY, serverOf, type Extra } from './illustration-fixtures.js';

const ended = {
  id: 'attempt-1',
  operation_id: '00000000-0000-4000-8000-00000000000a',
  execution_ref: 'workflow/run',
};

async function eraseOver(extra: Extra) {
  const { db, statements } = serverOf(
    { story: [{ id: STORY }], story_illustration: [] },
    (statement) =>
      statement.text.includes("set state = 'failed'")
        ? [ended]
        : extra(statement),
  );
  const notified: string[] = [];
  const { config } = configOver(db, {
    notify: (id) => {
      notified.push(id);
      return Promise.resolve();
    },
  });
  const quiet = console.error;
  const logged: unknown[] = [];
  console.error = (message: unknown) => logged.push(message);
  try {
    await eraseStory(config, STORY);
  } finally {
    console.error = quiet;
  }
  return { statements, notified, logged };
}

it('SP-131: erasure settles the calls an ended attempt left open', async () => {
  const { statements, notified } = await eraseOver(() => undefined);
  assert.ok(
    statements.some(
      (s) =>
        s.text.includes('from "model_call"') &&
        s.values.includes(ended.operation_id),
    ),
  );
  assert.deepEqual(notified, [STORY]);
});

it('SP-131: an attempt that cannot be closed is reported and does not fail the erasure', async () => {
  const { notified, logged } = await eraseOver((statement) => {
    if (statement.text.includes('from "model_call"')) {
      throw new Error('the calls are unreadable');
    }
    return undefined;
  });
  assert.deepEqual(logged, [`story play: attempt ${ended.id} was not closed`]);
  assert.deepEqual(notified, [STORY]);
});
