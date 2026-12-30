// Specification: every read of illustrations is served by an index or the primary key (IL-17). How
// PostgreSQL uses them among very many stories is proved with the story's reads, in Story Play.
import assert from 'node:assert/strict';
import { getTableConfig } from 'drizzle-orm/pg-core';
import { it } from 'vitest';
import { storyIllustration } from '../../src/db/tables/illustration.table.js';

/** The column lists an index or a key of the table serves. */
function paths(): string[] {
  const { columns, indexes } = getTableConfig(storyIllustration);
  return [
    ...columns.filter((column) => column.primary).map((column) => column.name),
    ...indexes.map((index) =>
      index.config.columns
        .map((column) => ('name' in column ? column.name : ''))
        .join(', '),
    ),
  ];
}

it.each([
  ['an illustration by story and passage', 'story_id, passage_number'],
  [
    'every illustration of a passage, newest first',
    'story_id, passage_number, created_at',
  ],
])('IL-17 %s are served by an index', (_name, columns) => {
  assert.ok(paths().includes(columns), paths().join(' | '));
});

// Not built: a passage has no offers yet.
it.todo(
  'IL-46 an index serves the newest illustration of each offer, and their count',
);
