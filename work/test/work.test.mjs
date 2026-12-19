// Specification tests of the work records tree: each test names the work/REQUIREMENTS.md statements it proves.
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, test } from 'node:test';

const root = new URL('../..', import.meta.url).pathname;
const prune = join(root, 'scripts/repo-tools/work-prune.mjs');
const archiveLeaf = /^(\d{4})-(\d{2})-(\d{2})--[a-z0-9][a-z0-9-]*$/;
const ledgerHeader = '| Item | Closed | Outcome | Locator |';
const remote = 'https://github.com/example/repo';

const dirs = (path) =>
  existsSync(path)
    ? readdirSync(path, { withFileTypes: true })
        .filter((e) => e.isDirectory())
        .map((e) => e.name)
    : [];

// Every item folder under work/archive/<month>/<area>/.
const archivedItems = (base) =>
  dirs(join(base, 'work/archive')).flatMap((month) =>
    dirs(join(base, 'work/archive', month)).flatMap((area) =>
      dirs(join(base, 'work/archive', month, area)).map((leaf) => ({
        month,
        area,
        leaf,
      })),
    ),
  );

const daysBefore = (date, today) =>
  Math.round((Date.parse(today) - Date.parse(date)) / 86_400_000);
const localToday = () => new Date().toLocaleDateString('en-CA');

// Rows of every pruned-items table in the ledger.
const ledgerRows = (base) =>
  readdirSync(join(base, 'work/ledger'))
    .filter((f) => f.endsWith('.md'))
    .flatMap((file) => {
      const lines = readFileSync(join(base, 'work/ledger', file), 'utf8').split(
        '\n',
      );
      const rows = [];
      for (let i = 0; i < lines.length; i++) {
        const cellsOf = (line) =>
          line
            .split('|')
            .slice(1, -1)
            .map((c) => c.trim())
            .join('|');
        if (cellsOf(lines[i]) !== cellsOf(ledgerHeader)) continue;
        for (let j = i + 2; j < lines.length && lines[j].startsWith('|'); j++) {
          rows.push({
            file,
            cells: lines[j]
              .split('|')
              .slice(1, -1)
              .map((c) => c.trim()),
          });
        }
      }
      return rows;
    });

// A throwaway repository: archive items (leaf → record text), other files (path → text).
const fixture = (leaves, files = {}, { withOrigin = true } = {}) => {
  const dir = mkdtempSync(join(tmpdir(), 'work-prune-'));
  const git = (...a) =>
    execFileSync('git', a, { cwd: dir, encoding: 'utf8' }).trim();
  git('init', '-q');
  git('config', 'user.email', 'fixture@example.invalid');
  git('config', 'user.name', 'fixture');
  if (withOrigin) git('remote', 'add', 'origin', `${remote}.git`);
  mkdirSync(join(dir, 'work/ledger'), { recursive: true });
  writeFileSync(join(dir, 'work/ledger/.keep'), '');
  for (const [leaf, record] of Object.entries(leaves)) {
    const path = join(dir, 'work/archive/2026-01/other', leaf);
    mkdirSync(join(path, 'evidence'), { recursive: true });
    writeFileSync(join(path, 'ISSUE.md'), record);
    writeFileSync(join(path, 'evidence/shot.png'), 'png');
  }
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(join(dir, path, '..'), { recursive: true });
    writeFileSync(join(dir, path), text);
  }
  git('add', '-A');
  git('commit', '-q', '-m', 'fixture');
  return { dir, git, head: git('rev-parse', 'HEAD') };
};
const record = (summary) =>
  `# Item\n\n**Type:** Fix\n**State:** ${summary}\n\nProse.\n`;
const runPrune = (dir, today = '2026-01-05') =>
  spawnSync('node', [prune, '--today', today], { cwd: dir, encoding: 'utf8' });

describe('closing and deleting work items', () => {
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

  test('WK-3 work:prune deletes items closed two or more days ago and writes one row for each', () => {
    const { dir, git, head } = fixture({
      '2026-01-01--old-item': record('Done'),
      '2026-01-03--two-days': record('Done'),
      '2026-01-04--recent-item': record('Done'),
    });
    const result = runPrune(dir);
    assert.equal(result.status, 0, result.stderr);
    assert.deepEqual(
      archivedItems(dir).map((i) => i.leaf),
      ['2026-01-04--recent-item'],
    );
    const rows = ledgerRows(dir);
    assert.deepEqual(
      rows.map((r) => [r.file, r.cells[0]]),
      [
        ['2026-01.md', '`2026-01-01--old-item`'],
        ['2026-01.md', '`2026-01-03--two-days`'],
      ],
    );
    assert.match(
      git(
        'show',
        `${head}:work/archive/2026-01/other/2026-01-01--old-item/ISSUE.md`,
      ),
      /State/,
    );
  });

  test('WK-3 an item that already has a ledger row gets no second one', () => {
    const { dir } = fixture(
      { '2026-01-01--old-item': record('Done') },
      {
        'work/ledger/2026-01.md':
          '# Ledger\n\n| Leaf | Note |\n| --- | --- |\n| `2026-01-01--old-item` | Done |\n',
      },
    );
    assert.equal(runPrune(dir).status, 0);
    assert.deepEqual(archivedItems(dir), []);
    assert.deepEqual(ledgerRows(dir), []);
  });

  test('WK-4 links into a deleted item become permanent links; code blocks stay as written', () => {
    const item = 'work/archive/2026-01/other/2026-01-01--old-item';
    const page = [
      `[file](../../archive/2026-01/other/2026-01-01--old-item/ISSUE.md#outcome)`,
      `[folder](../../archive/2026-01/other/2026-01-01--old-item/)`,
      `[area](../../archive/2026-01/other)`,
      `[titled](<../../archive/2026-01/other/2026-01-01--old-item/ISSUE.md> "Title")`,
      `![shot](../../archive/2026-01/other/2026-01-01--old-item/evidence/shot.png)`,
      `[ref]: ../../archive/2026-01/other/2026-01-01--old-item/ISSUE.md`,
      `[kept](../../archive/README.md) [here](#here) [odd](50%.md)`,
      '```\n[code](../../archive/2026-01/other/2026-01-01--old-item/ISSUE.md)\n```\n',
    ].join('\n\n');
    const { dir, head } = fixture(
      { '2026-01-01--old-item': record('Done') },
      {
        'work/open/item/ISSUE.md': page,
        'work/archive/README.md': '# Archive\n',
      },
    );
    assert.equal(runPrune(dir).status, 0);
    const at = (kind, path) => `${remote}/${kind}/${head}/${path}`;
    assert.equal(
      readFileSync(join(dir, 'work/open/item/ISSUE.md'), 'utf8'),
      [
        `[file](${at('blob', `${item}/ISSUE.md`)}#outcome)`,
        `[folder](${at('tree', item)})`,
        `[area](${at('tree', 'work/archive/2026-01/other')})`,
        `[titled](${at('blob', `${item}/ISSUE.md`)} "Title")`,
        `![shot](${at('raw', `${item}/evidence/shot.png`)})`,
        `[ref]: ${at('blob', `${item}/ISSUE.md`)}`,
        `[kept](../../archive/README.md) [here](#here) [odd](50%.md)`,
        '```\n[code](../../archive/2026-01/other/2026-01-01--old-item/ISSUE.md)\n```\n',
      ].join('\n\n'),
    );
  });

  test('WK-8 every file work:prune writes passes the format check', () => {
    const page = [
      '| Item | Link |',
      '| ---- | ---- |',
      '| a    | [old](../../archive/2026-01/other/2026-01-01--old-item/ISSUE.md) |',
      '',
    ].join('\n');
    const { dir } = fixture(
      { '2026-01-01--old-item': record('Done') },
      { 'work/open/item/ISSUE.md': page },
    );
    assert.equal(runPrune(dir).status, 0);
    const check = spawnSync(
      join(root, 'node_modules/.bin/prettier'),
      ['--check', 'work/open/item/ISSUE.md', 'work/ledger/2026-01.md'],
      { cwd: dir, encoding: 'utf8' },
    );
    assert.equal(check.status, 0, check.stdout + check.stderr);
  });

  for (const [cause, setup, today, message] of [
    [
      'a misnamed folder',
      { files: { 'work/archive/2026-01/other/misnamed/ISSUE.md': 'x' } },
      '2026-01-05',
      /misnamed/,
    ],
    [
      'a folder under the wrong month',
      {
        files: { 'work/archive/2026-02/other/2026-01-01--wrong/ISSUE.md': 'x' },
      },
      '2026-01-05',
      /wrong/,
    ],
    ['an invalid --today', {}, '2026-13-45', /calendar date/],
    ['uncommitted changes', { dirty: true }, '2026-01-05', /uncommitted/],
    [
      'an untracked file in the archive',
      { untracked: true },
      '2026-01-05',
      /untracked/,
    ],
    ['no origin remote', { withOrigin: false }, '2026-01-05', /origin/],
  ]) {
    test(`WK-5 work:prune refuses ${cause} and changes nothing`, () => {
      const { dir, git } = fixture(
        { '2026-01-01--old-item': record('Done') },
        {
          'work/open/item/ISSUE.md':
            '[x](../../archive/2026-01/other/2026-01-01--old-item/ISSUE.md)\n',
          ...setup.files,
        },
        { withOrigin: setup.withOrigin ?? true },
      );
      if (setup.dirty)
        writeFileSync(join(dir, 'work/open/item/ISSUE.md'), 'edited\n');
      if (setup.untracked) {
        writeFileSync(
          join(dir, 'work/archive/2026-01/other/2026-01-01--old-item/new.md'),
          'x\n',
        );
      }
      const before = git('status', '--porcelain');
      const result = runPrune(dir, today);
      assert.notEqual(result.status, 0);
      assert.match(result.stderr, message);
      assert.equal(git('status', '--porcelain'), before);
      assert.ok(
        existsSync(
          join(dir, 'work/archive/2026-01/other/2026-01-01--old-item'),
        ),
      );
    });
  }
});

describe('the ledger', () => {
  test('WK-6 a pruned row is one line with a short outcome and a resolvable locator', () => {
    const long = `Done. ${'word '.repeat(60)}`;
    const { dir } = fixture({
      '2026-01-01--long-item': record(long),
      '2026-01-02--no-state':
        '# Item\n\n**Type:** Fix\n**Owner:** x\n\nSpans\ntwo lines | with a pipe.\n',
    });
    assert.equal(runPrune(dir).status, 0);
    const rows = ledgerRows(dir);
    assert.equal(rows.length, 2);
    for (const { cells } of rows) {
      assert.equal(cells.length, 4, cells.join(' | '));
      const [item, closed, outcome, locator] = cells;
      assert.equal(closed, item.slice(1, 11));
      assert.ok(outcome.length > 0 && outcome.length <= 120, outcome);
      assert.match(locator, /^`[0-9a-f]{40}:work\/archive\/[^`]+`$/);
      assert.equal(
        spawnSync('git', ['cat-file', '-e', locator.replaceAll('`', '')], {
          cwd: dir,
        }).status,
        0,
      );
    }
    assert.equal(rows[1].cells[2], 'Spans');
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
});

describe('invariants', () => {
  test('WK-7 no archived item closed more than two days ago remains in the tree', () => {
    const today = localToday();
    const overdue = archivedItems(root)
      .filter(
        ({ leaf }) =>
          archiveLeaf.test(leaf) && daysBefore(leaf.slice(0, 10), today) > 2,
      )
      .map(({ month, area, leaf }) => `work/archive/${month}/${area}/${leaf}`);
    assert.deepEqual(
      overdue,
      [],
      'run `pnpm work:prune` and commit the result',
    );
  });
});
