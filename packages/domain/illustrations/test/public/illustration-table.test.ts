// Specification: what an illustration's record holds and what its table allows (IL-1, IL-15, IL-16).
import { getTableConfig } from 'drizzle-orm/pg-core';
import assert from 'node:assert/strict';
import { it } from 'vitest';
import {
  storyIllustration,
  storyIllustrationOffer,
} from '../../src/db/tables/index.js';

it('IL-15 IL-16 IL-45: the illustration table allows one live record per unnumbered passage and per offer and one record per job, and ties each to what it names', () => {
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
  const offered = unique.find(
    (i) => i.name === 'story_illustration_live_offer_idx',
  );
  assert.equal(offered?.unique, true);
  assert.deepEqual(
    offered.columns.map((c) => ('name' in c ? c.name : '')),
    ['story_id', 'passage_number', 'offer_number'],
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
    'story_illustration_offer_fkey',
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
    'offer_number',
    'passage_number',
    'state',
    'story_id',
    'updated_at',
  ]);
});

it('IL-44 an offer is known by its story, passage and number, from 1 to 8, of a story that exists', () => {
  const config = getTableConfig(storyIllustrationOffer);
  assert.deepEqual(
    config.primaryKeys.map((key) => key.columns.map((column) => column.name)),
    [['story_id', 'passage_number', 'number']],
  );
  assert.deepEqual(
    config.foreignKeys.map((key) => key.getName()),
    ['story_illustration_offer_story_id_fkey'],
  );
  assert.deepEqual(config.checks.map((c) => c.name).sort(), [
    'story_illustration_offer_number_check',
    'story_illustration_offer_passage_number_check',
    'story_illustration_offer_shape_check',
  ]);
});

// Not built: the migrations of C3 and C4. IL-40 to IL-42 move to their tests.
it.todo(
  'IL-40 the migration of C3 gives each illustration from before an offer and changes nothing else',
);
it.todo(
  'IL-41 that migration stops at too many passages, or at an illustration without its passage, and changes nothing',
);
it.todo(
  'IL-42 the migration of C4 numbers what was ordered meanwhile, and a number is then required',
);
