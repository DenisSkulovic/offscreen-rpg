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

it('IL-17 the illustrations of a story, and of one passage of it, are served by an index', () => {
  assert.ok(
    paths().includes('story_id, passage_number, created_at'),
    paths().join(' | '),
  );
});

it('IL-46 the newest illustration of each offer of a passage, and the count of the shown ones, are served by an index', () => {
  assert.ok(
    paths().includes('story_id, passage_number, offer_number, created_at'),
    paths().join(' | '),
  );
});
