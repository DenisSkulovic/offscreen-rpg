// Specification: a participant's request, a passage's offer and image, the restart of pending
// illustrations and the discarding of a story's records (SP-208 to SP-213, SP-217, SP-218, SP-221), and what the record holds (SP-219).
import { getTableConfig } from 'drizzle-orm/pg-core';
import assert from 'node:assert/strict';
import { it } from 'vitest';
import { storyIllustration } from '../../src/db/tables/illustration.table.js';

it('SP-209, SP-212: the illustration table allows one live record per passage and one record per job, and ties both to what they name', () => {
  const config = getTableConfig(storyIllustration);
  const unique = config.indexes.map((i) => i.config);
  const live = unique.find(
    (i) => i.name === 'story_illustration_live_passage_idx',
  );
  assert.equal(live?.unique, true);
  assert.deepEqual(
    live.columns.map((c) => ('name' in c ? c.name : '')),
    ['story_id', 'passage_number'],
  );
  assert.ok(
    live.where !== undefined,
    'a failed record does not hold the passage',
  );
  assert.equal(
    unique.find((i) => i.name === 'story_illustration_job_id_idx')?.unique,
    true,
  );
  assert.deepEqual(config.foreignKeys.map((f) => f.getName()).sort(), [
    'story_illustration_job_id_fkey',
    'story_illustration_story_id_fkey',
  ]);
  assert.deepEqual(config.checks.map((c) => c.name).sort(), [
    'story_illustration_passage_number_check',
    'story_illustration_state_check',
  ]);
});

it('SP-219 the illustration record holds its facts and the job id, and no prompt or passage text', () => {
  const { columns } = getTableConfig(storyIllustration);
  assert.deepEqual(columns.map((column) => column.name).sort(), [
    'actor_id',
    'created_at',
    'failure',
    'id',
    'job_id',
    'passage_number',
    'state',
    'story_id',
    'updated_at',
  ]);
});
