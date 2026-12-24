// Static check of this repository's own archive and ledger (work/REQUIREMENTS.md). The tools that
// write and check them are tested in work.integration.ts.
import { execFileSync } from 'node:child_process';
import { resolve } from 'node:path';
import { expect, test } from 'vitest';

import { archivedItems, ledgerRows } from './records.ts';

const ROOT = resolve(import.meta.dirname, '../..');
const ARCHIVE_LEAF = /^(\d{4}-\d{2})-\d{2}--[a-z0-9][a-z0-9-]*$/;

const daysBefore = (date: string, today: string): number =>
  Math.round((Date.parse(today) - Date.parse(date)) / 86_400_000);
const localToday = (): string => new Date().toLocaleDateString('en-CA');

test('WK-2 every archived item is filed under its closing month as <date>--<slug>', () => {
  const misfiled = archivedItems(ROOT).filter(
    ({ month, leaf }) => ARCHIVE_LEAF.exec(leaf)?.[1] !== month,
  );
  expect(misfiled).toEqual([]);
});

test('WK-6 every pruned row in this repository resolves', () => {
  const rows = ledgerRows(ROOT);
  const locators = rows.map(({ cells }) => cells[3]?.replaceAll('`', '') ?? '');
  expect(rows.filter(({ cells }) => cells.length !== 4)).toEqual([]);
  expect(
    locators.filter(
      (locator) => !/^[0-9a-f]{40}:work\/archive\//.test(locator),
    ),
  ).toEqual([]);
  // Git answers each locator it cannot find with a line that ends in "missing".
  const answers = execFileSync('git', ['cat-file', '--batch-check'], {
    cwd: ROOT,
    encoding: 'utf8',
    input: locators.join('\n'),
  });
  expect(answers.match(/^.* missing$/gm) ?? []).toEqual([]);
});

test('WK-7 no archived item closed more than two days ago remains in the tree', () => {
  const today = localToday();
  const overdue = archivedItems(ROOT)
    .filter(
      ({ leaf }) =>
        ARCHIVE_LEAF.test(leaf) && daysBefore(leaf.slice(0, 10), today) > 2,
    )
    .map(({ month, area, leaf }) => `work/archive/${month}/${area}/${leaf}`);
  expect(overdue, 'run `pnpm work:prune` and commit the result').toEqual([]);
});
