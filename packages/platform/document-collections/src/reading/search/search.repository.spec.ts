import { expect, test } from 'vitest';
import { scriptedDatabase } from '@offscreen/db/testing';
import { SearchRepository } from './search.repository.js';

test.each([
  { asked: 2500.9, set: '2500' },
  { asked: 0.2, set: '1' },
  { asked: -4, set: '1' },
])(
  'DC-89 a time of $asked ms bounds the statements of the transaction to $set ms',
  async ({ asked, set }) => {
    const { db, queries } = scriptedDatabase([
      { statement: /set_config\( 'statement_timeout', \$1, TRUE \)/ },
    ]);

    await db.transaction((tx) =>
      new SearchRepository().setStatementTimeout(tx, asked),
    );

    expect(queries().map(({ values }) => values)).toStrictEqual([[set]]);
  },
);
