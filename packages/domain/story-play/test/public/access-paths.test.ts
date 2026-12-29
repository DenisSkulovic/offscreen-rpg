// Specification: every access path of a story's records has an index of these columns, in this order
// (SP-165). That the recovery query uses its index is proved in recovery-order.integration.
import assert from 'node:assert/strict';
import { it } from 'vitest';
import { getTableConfig, type PgTable } from 'drizzle-orm/pg-core';
import {
  storyAttempt,
  storyPassage,
  storyStep,
} from '../../src/db/tables/progression.table.js';
import { storyWorkspaceRevision } from '../../src/db/tables/record.table.js';
import { storyIllustration } from '../../src/db/tables/illustration.table.js';

/** The columns of every key and index of the table, in order. */
function pathsOf(table: PgTable): string[] {
  const { indexes, primaryKeys, uniqueConstraints } = getTableConfig(table);
  return [
    ...indexes.map(({ config }) => config.columns),
    ...[...primaryKeys, ...uniqueConstraints].map(({ columns }) => columns),
  ].map((columns) =>
    columns.map((c) => ('name' in c ? c.name : '')).join(', '),
  );
}

it.each([
  ['passages by story and number', storyPassage, 'story_id, number'],
  ['a step by story and base', storyStep, 'story_id, base'],
  ['the latest step of a story', storyStep, 'story_id, base, setup_number'],
  ['the attempts of a step', storyAttempt, 'step_id, number'],
  [
    'unfinished attempts for recovery',
    storyAttempt,
    'recovery_examined_at, id',
  ],
  ['the workspace of a step', storyWorkspaceRevision, 'step_id, revision'],
  [
    'an illustration by story and passage',
    storyIllustration,
    'story_id, passage_number',
  ],
  [
    'every illustration of a passage, newest first',
    storyIllustration,
    'story_id, passage_number, created_at',
  ],
])('SP-165 %s are served by an index', (_name, table, columns) => {
  assert.ok(pathsOf(table).includes(columns), pathsOf(table).join(' | '));
});
