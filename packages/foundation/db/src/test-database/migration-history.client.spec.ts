import { resolve } from 'node:path';
import { expect, test } from 'vitest';

import { MigrationHistoryClient } from './migration-history.client.js';

/** Three migrations in its journal, and no file for the third: reading that one would fail. */
const HISTORY = resolve(import.meta.dirname, '../../test/fixtures/history');

test('DB-57 the history is its journal and the file of each migration through the named one', () => {
  const histories = new MigrationHistoryClient(HISTORY);

  const history = histories.read('0001_b');

  expect(history).toStrictEqual({
    'meta/_journal.json': JSON.stringify({
      entries: [{ tag: '0000_a' }, { tag: '0001_b' }],
    }),
    '0000_a.sql': 'SELECT\n  1;\n',
    '0001_b.sql': 'SELECT\n  2;\n',
  });
});
