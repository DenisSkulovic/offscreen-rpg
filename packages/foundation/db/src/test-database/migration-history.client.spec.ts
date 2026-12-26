import { parse, relative, resolve } from 'node:path';
import { expect, test, vi } from 'vitest';

import { MigrationHistoryClient } from './migration-history.client.js';

/** Three migrations in its journal, and no file for the third: reading that one would fail. */
const HISTORY = resolve(import.meta.dirname, '../../test/fixtures/history');
const REPOSITORY = resolve(import.meta.dirname, '../../../../..');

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

test('DB-75 a relative name starts at the repository of this package, from whatever folder the run starts', () => {
  vi.spyOn(process, 'cwd').mockReturnValue(parse(import.meta.dirname).root);

  const history = new MigrationHistoryClient(
    relative(REPOSITORY, HISTORY),
  ).read('0000_a');

  expect(Object.keys(history)).toStrictEqual([
    'meta/_journal.json',
    '0000_a.sql',
  ]);
});

test('DB-75 a folder without a journal is refused by the name of the variable and the command', () => {
  const naming = () => new MigrationHistoryClient(import.meta.dirname);

  expect(naming).toThrow(
    /^DB_TEST_MIGRATIONS .*meta\/_journal\.json\. .*scripts\/test-services\.sh start/,
  );
});
