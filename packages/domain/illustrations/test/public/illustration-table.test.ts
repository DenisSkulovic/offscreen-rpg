// Specification: what an illustration's record holds and what its table allows (IL-1, IL-15, IL-16).
import { getTableConfig } from 'drizzle-orm/pg-core';
import assert from 'node:assert/strict';
import { it } from 'vitest';
import { storyIllustration } from '../../src/db/tables/illustration.table.js';

it('IL-15 IL-16: the illustration table allows one live record per passage and one record per job, and ties both to what they name', () => {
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

it('IL-15 the illustration record holds its facts and the job id, and no prompt or passage text', () => {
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

// Not built: a passage has no offers yet. IL-40 to IL-42 move to the tests of their migrations.
it.todo(
  'IL-40 the migration of C3 gives each illustration from before an offer and changes nothing else',
);
it.todo(
  'IL-41 that migration stops at too many passages, or at an illustration without its passage, and changes nothing',
);
it.todo(
  'IL-42 the migration of C4 numbers what was ordered meanwhile, and a number is then required',
);
it.todo(
  'IL-44 the database refuses a number outside 1 to 8, a second offer of it and an unknown story',
);
it.todo(
  'IL-45 the database allows one live illustration for each offer, of an offer that exists',
);
