import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, parse, resolve } from 'node:path';
import { expect, onTestFinished, test, vi } from 'vitest';

import { MigrationHistoryClient } from './migration-history.client.js';

/** Three migrations in its journal, and no file for the third: reading that one would fail. */
const HISTORY = resolve(import.meta.dirname, '../../test/fixtures/history');

/** A repository of its own with a history in `history/`, and a process working deep inside it. */
function repository(): string {
  const root = mkdtempSync(join(tmpdir(), 'repository-'));
  onTestFinished(() => {
    rmSync(root, { recursive: true, force: true });
  });
  writeFileSync(join(root, 'pnpm-workspace.yaml'), '');
  mkdirSync(join(root, 'history/meta'), { recursive: true });
  writeFileSync(join(root, 'history/meta/_journal.json'), '{"entries":[]}');
  mkdirSync(join(root, 'packages/a'), { recursive: true });
  vi.spyOn(process, 'cwd').mockReturnValue(join(root, 'packages/a'));
  return root;
}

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

test('DB-75 a relative name starts at the repository above the working directory', () => {
  repository();

  const history = new MigrationHistoryClient('history').read();

  expect(history).toStrictEqual({ 'meta/_journal.json': '{"entries":[]}' });
});

test('DB-75 a folder without a journal is refused by the name of the variable', () => {
  const root = repository();

  const naming = () => new MigrationHistoryClient(join(root, 'packages'));

  expect(naming).toThrow(/^DB_TEST_MIGRATIONS .*meta\/_journal\.json/);
});

test('DB-75 a relative name outside any repository is refused by the name of the variable', () => {
  vi.spyOn(process, 'cwd').mockReturnValue(parse(tmpdir()).root);

  const naming = () => new MigrationHistoryClient('history');

  expect(naming).toThrow(/^DB_TEST_MIGRATIONS .*pnpm-workspace\.yaml/);
});
