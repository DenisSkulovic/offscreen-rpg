import { editFiles } from '@offscreen/config/edited-files';
import { expect, test } from 'vitest';

import { MigrationHistoryClient } from './migration-history.client.js';

test('DB-57 the history is its journal and the file of each migration through the named one', () => {
  editFiles('/no-such-history', {
    'meta/_journal.json': JSON.stringify({
      entries: [{ tag: '0000_a' }, { tag: '0001_b' }, { tag: '0002_c' }],
    }),
    '0000_a.sql': 'one',
    '0001_b.sql': 'two',
    // 0002_c is not there: a file past the named migration is not read.
  });
  const histories = new MigrationHistoryClient('/no-such-history');

  const history = histories.read('0001_b');

  expect(history).toStrictEqual({
    'meta/_journal.json': JSON.stringify({
      entries: [{ tag: '0000_a' }, { tag: '0001_b' }],
    }),
    '0000_a.sql': 'one',
    '0001_b.sql': 'two',
  });
});
