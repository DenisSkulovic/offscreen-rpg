import { test } from 'node:test';
import { scriptedDatabase } from '@offscreen/db/testing';
import { SearchRepository } from './search.repository.js';

test('DC-89 the statement timeout is set local, in whole milliseconds of at least 1', async () => {
  for (const [ms, set] of [
    [2500.9, '2500'],
    [0.2, '1'],
    [-4, '1'],
  ] as const) {
    const { db } = scriptedDatabase([
      {
        statement: "set_config('statement_timeout', $1, true)",
        values: [set],
      },
    ]);
    await db.transaction((tx) =>
      new SearchRepository().setStatementTimeout(tx, ms),
    );
  }
});
