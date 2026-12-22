// Static check of this repository's own archive and ledger (work/REQUIREMENTS.md). The tools that
// write and check them are tested in work.integration.mjs.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { test } from 'node:test';
import { archivedItems, ledgerRows } from './records.mjs';

const root = new URL('../..', import.meta.url).pathname;
const archiveLeaf = /^(\d{4})-(\d{2})-(\d{2})--[a-z0-9][a-z0-9-]*$/;

const daysBefore = (date, today) =>
  Math.round((Date.parse(today) - Date.parse(date)) / 86_400_000);
const localToday = () => new Date().toLocaleDateString('en-CA');

test('WK-2 every archived item is filed under its closing month as <date>--<slug>', () => {
  for (const { month, leaf } of archivedItems(root)) {
    const match = archiveLeaf.exec(leaf);
    assert.ok(
      match,
      `archive folder ${month}/…/${leaf} does not match <yyyy-mm-dd>--<slug>`,
    );
    assert.equal(
      `${match[1]}-${match[2]}`,
      month,
      `${leaf} is filed under ${month}`,
    );
  }
});

test('WK-6 every pruned row in this repository resolves', () => {
  for (const { file, cells } of ledgerRows(root)) {
    assert.equal(cells.length, 4, `${file}: ${cells.join(' | ')}`);
    const locator = cells[3].replaceAll('`', '');
    assert.match(
      locator,
      /^[0-9a-f]{40}:work\/archive\//,
      `${file}: ${locator}`,
    );
    assert.equal(
      spawnSync('git', ['cat-file', '-e', locator], { cwd: root }).status,
      0,
      `${file}: ${locator}`,
    );
  }
});

test('WK-7 no archived item closed more than two days ago remains in the tree', () => {
  const today = localToday();
  const overdue = archivedItems(root)
    .filter(
      ({ leaf }) =>
        archiveLeaf.test(leaf) && daysBefore(leaf.slice(0, 10), today) > 2,
    )
    .map(({ month, area, leaf }) => `work/archive/${month}/${area}/${leaf}`);
  assert.deepEqual(overdue, [], 'run `pnpm work:prune` and commit the result');
});
