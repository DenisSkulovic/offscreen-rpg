// Specification tests of the work record tools on fixture trees: each test names the work/REQUIREMENTS.md statements it proves.
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import process from 'node:process';
import { check as isFormatted } from 'prettier';
import { describe, onTestFinished, test } from 'vitest';

import { archivedItems, ledgerRows } from './records.ts';

const TOOLS = resolve(import.meta.dirname, '../../scripts/repo-tools');
const PRUNE = join(TOOLS, 'work-prune.mjs');
const CHECK = join(TOOLS, 'check-work.mjs');
const REMOTE = 'https://github.com/example/repo';

type Files = Readonly<Record<string, string>>;

/** A folder of its own for the case, removed when the case ends. */
function tree(files: Files) {
  const dir = mkdtempSync(join(tmpdir(), 'work-'));
  onTestFinished(() => {
    rmSync(dir, { recursive: true, force: true });
  });
  const write = (path: string, text: string): void => {
    mkdirSync(dirname(join(dir, path)), { recursive: true });
    writeFileSync(join(dir, path), text);
  };
  const read = (path: string): string => readFileSync(join(dir, path), 'utf8');
  const git = (...args: string[]): string =>
    execFileSync('git', args, {
      cwd: dir,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    }).trim();
  for (const [path, text] of Object.entries(files)) {
    write(path, text);
  }
  /** Makes the tree a repository whose one commit holds its files, and returns that commit. */
  const commit = (): string => {
    git('init', '-q', '-b', 'main');
    git('config', 'user.email', 'fixture@example.invalid');
    git('config', 'user.name', 'fixture');
    git('add', '-A');
    git('commit', '-q', '-m', 'fixture');
    return git('rev-parse', 'HEAD');
  };
  return { dir, git, read, write, commit };
}

const ARCHIVE = 'work/archive/2026-01/other';
const OLD_ITEM = `${ARCHIVE}/2026-01-01--old-item`;
const record = (state: string) =>
  `# Item\n\n**Type:** Fix\n**State:** ${state}\n\nProse.\n`;
/** The files of an archived item, by its folder's name. */
const archived = (leaf: string, text = record('Done')): Files => ({
  [`${ARCHIVE}/${leaf}/ISSUE.md`]: text,
  [`${ARCHIVE}/${leaf}/evidence/shot.png`]: 'png',
});

/** A committed repository with an origin and an empty ledger. */
function repository(files: Files) {
  const made = tree({ 'work/ledger/.keep': '', ...files });
  const head = made.commit();
  made.git('remote', 'add', 'origin', `${REMOTE}.git`);
  return { ...made, head };
}
const runPrune = (cwd: string, today = '2026-01-05') =>
  spawnSync(process.execPath, [PRUNE, '--today', today], {
    cwd,
    encoding: 'utf8',
  });

describe('closing and deleting work items', () => {
  test('WK-3 WK-6 WK-8 work:prune deletes items closed two or more days ago and writes one formatted row with a short outcome and a resolvable locator for each', async () => {
    const page = 'work/open/item/ISSUE.md';
    const { dir, git, head, read } = repository({
      ...archived(
        '2026-01-01--old-item',
        record(`Done. ${'word '.repeat(60)}`),
      ),
      ...archived(
        '2026-01-03--two-days',
        '# Item\n\n**Type:** Fix\n**Owner:** x\n\nSpans\ntwo lines | with a pipe.\n',
      ),
      ...archived('2026-01-04--recent-item'),
      [page]: `| Item | Link |\n| ---- | ---- |\n| a    | [old](../../../${OLD_ITEM}/ISSUE.md) |\n`,
    });
    const { status, stderr } = runPrune(dir);
    assert.equal(status, 0, stderr);
    assert.deepEqual(
      archivedItems(dir).map(({ leaf }) => leaf),
      ['2026-01-04--recent-item'],
    );
    const ledger = 'work/ledger/2026-01.md';
    const [old, twoDays, ...others] = ledgerRows(dir);
    assert.deepEqual(others, []);
    assert.deepEqual(old, {
      file: '2026-01.md',
      cells: [
        '`2026-01-01--old-item`',
        '2026-01-01',
        old?.cells[2],
        `\`${head}:${OLD_ITEM}\``,
      ],
    });
    assert.match(old.cells[2] ?? '', /^State: Done\. word .{1,100}…$/);
    assert.ok((old.cells[2] ?? '').length <= 120);
    assert.deepEqual(twoDays?.cells, [
      '`2026-01-03--two-days`',
      '2026-01-03',
      'Spans',
      `\`${head}:${ARCHIVE}/2026-01-03--two-days\``,
    ]);
    assert.match(git('show', `${head}:${OLD_ITEM}/ISSUE.md`), /State/);
    for (const filepath of [page, ledger]) {
      assert.ok(await isFormatted(read(filepath), { filepath }), filepath);
    }
  });

  test('WK-4 links into a deleted item become permanent links; code blocks stay as written', () => {
    const page = 'work/open/item/ISSUE.md';
    const kept = [
      '[kept](../../archive/README.md) [here](#here) [odd](50%.md)',
      '```\n[code](../../archive/2026-01/other/2026-01-01--old-item/ISSUE.md)\n```\n',
    ];
    const { dir, head, read } = repository({
      ...archived('2026-01-01--old-item'),
      'work/archive/README.md': '# Archive\n',
      [page]: [
        `[file](../../archive/2026-01/other/2026-01-01--old-item/ISSUE.md#outcome)`,
        `[folder](../../archive/2026-01/other/2026-01-01--old-item/)`,
        `[area](../../archive/2026-01/other)`,
        `[titled](<../../archive/2026-01/other/2026-01-01--old-item/ISSUE.md> "Title")`,
        `![shot](../../archive/2026-01/other/2026-01-01--old-item/evidence/shot.png)`,
        `[ref]: ../../archive/2026-01/other/2026-01-01--old-item/ISSUE.md`,
        ...kept,
      ].join('\n\n'),
    });
    assert.equal(runPrune(dir).status, 0);
    const at = (kind: string, path: string) =>
      `${REMOTE}/${kind}/${head}/${path}`;
    assert.equal(
      read(page),
      [
        `[file](${at('blob', `${OLD_ITEM}/ISSUE.md`)}#outcome)`,
        `[folder](${at('tree', OLD_ITEM)})`,
        `[area](${at('tree', ARCHIVE)})`,
        `[titled](${at('blob', `${OLD_ITEM}/ISSUE.md`)} "Title")`,
        `![shot](${at('raw', `${OLD_ITEM}/evidence/shot.png`)})`,
        `[ref]: ${at('blob', `${OLD_ITEM}/ISSUE.md`)}`,
        ...kept,
      ].join('\n\n'),
    );
  });

  type Repository = ReturnType<typeof repository>;
  test.each<{
    cause: string;
    files?: Files;
    today?: string;
    spoil?: (made: Repository) => void;
    reason: RegExp;
  }>([
    {
      cause: 'a misnamed folder',
      files: { [`${ARCHIVE}/misnamed/ISSUE.md`]: 'x' },
      reason: /misnamed/,
    },
    {
      cause: 'a folder under the wrong month',
      files: { 'work/archive/2026-02/other/2026-01-01--wrong/ISSUE.md': 'x' },
      reason: /wrong/,
    },
    {
      cause: 'an invalid --today',
      today: '2026-13-45',
      reason: /calendar date/,
    },
    {
      cause: 'uncommitted changes',
      spoil: ({ write }) => {
        write('work/open/item/ISSUE.md', 'edited\n');
      },
      reason: /uncommitted/,
    },
    {
      cause: 'an untracked file in the archive',
      spoil: ({ write }) => {
        write(`${OLD_ITEM}/new.md`, 'x\n');
      },
      reason: /untracked/,
    },
    {
      cause: 'no origin remote',
      spoil: ({ git }) => {
        git('remote', 'remove', 'origin');
      },
      reason: /origin/,
    },
  ])(
    'WK-5 work:prune refuses $cause and changes nothing',
    ({ files = {}, today, spoil, reason }) => {
      const made = repository({
        ...archived('2026-01-01--old-item'),
        'work/open/item/ISSUE.md': `[x](../../../${OLD_ITEM}/ISSUE.md)\n`,
        ...files,
      });
      spoil?.(made);
      const before = made.git('status', '--porcelain');
      const { status, stderr } = runPrune(made.dir, today);
      assert.notEqual(status, 0);
      assert.match(stderr, reason);
      assert.equal(made.git('status', '--porcelain'), before);
      assert.ok(existsSync(join(made.dir, OLD_ITEM)));
    },
  );
});

// The open records (WK-9 to WK-15), checked by pnpm check:work against fixture trees.
const ISSUE_HEADINGS = [
  'Outcome',
  'Requirements',
  'Scope',
  'Specification impact',
  'Plan',
  'Verification plan',
  'Footprint',
  'Progress',
];
const issueRecord = (state: string, extra = ''): string =>
  `# X-1 | x\n\n**State:** ${state}\n${extra}\n${ISSUE_HEADINGS.map((h) => `## ${h}\n\nx\n`).join('\n')}`;
const openTable = (...rows: string[]): string =>
  `## Open\n\n| Item | Standing |\n| --- | --- |\n${rows.map((row) => `| ${row} | x |\n`).join('')}\n## Elsewhere\n`;

const TODAY = '2026-12-19';
const ISSUE = 'work/open/e/i/ISSUE.md';
/** A passing tree, one top-level epic holding one issue, with the given files changed. */
const openTree = (changed: Files = {}) =>
  tree({
    'STATUS.md': `# Status\n\n**As of:** ${TODAY}\n`,
    'work/README.md': openTable('[E](open/e/EPIC.md)'),
    'work/open/e/EPIC.md': '# E\n\n**State:** In progress\n',
    [ISSUE]: issueRecord('Done'),
    ...changed,
  });
const runCheck = ({ dir }: { dir: string }) => {
  const { status, stdout, stderr } = spawnSync(
    process.execPath,
    [CHECK, '--root', dir, '--today', TODAY],
    { encoding: 'utf8' },
  );
  return { status, out: stdout + stderr };
};
const passes = (made: { dir: string }): void => {
  const { status, out } = runCheck(made);
  assert.equal(status, 0, out);
};
const refuses = (made: { dir: string }, cause: RegExp): void => {
  const { status, out } = runCheck(made);
  assert.notEqual(status, 0, out);
  assert.match(out, cause);
};

describe('the open records', () => {
  test('WK-9 to WK-15 a consistent tree passes', () => {
    passes(openTree());
  });

  test('WK-9 an item folder without a record is refused', () => {
    refuses(openTree({ 'work/open/e/stray/notes.md': 'x' }), /WK-9.*e\/stray/);
  });

  test.each([
    ['an unknown state', 'Finished'],
    ['a state with a qualifier on the line', 'Done (2026-12-11)'],
  ])('WK-10 %s is refused', (_, state) => {
    refuses(openTree({ [ISSUE]: issueRecord(state) }), /WK-10.*i\/ISSUE\.md/);
  });

  test('WK-11 a top-level item in a terminal state is refused', () => {
    refuses(
      openTree({ 'work/open/e/EPIC.md': '# E\n\n**State:** Cancelled\n' }),
      /WK-11.*work\/open\/e/,
    );
  });

  test('WK-11 a terminal nested item under a terminal parent is refused', () => {
    refuses(
      openTree({
        'work/open/e/p/PROPOSAL.md': '# P\n\n**State:** Done\n',
        'work/open/e/p/i2/ISSUE.md': issueRecord('Done'),
      }),
      /WK-11.*i2/,
    );
  });

  test('WK-12 an Open table that misses a top-level folder is refused', () => {
    refuses(
      openTree({ 'work/open/f/ISSUE.md': issueRecord('Proposed') }),
      /WK-12.*f/,
    );
  });

  test('WK-12 an Open table that lists a missing folder is refused', () => {
    refuses(
      openTree({
        'work/README.md': openTable(
          '[E](open/e/EPIC.md)',
          '[G](open/g/EPIC.md)',
        ),
      }),
      /WK-12.*g/,
    );
  });

  test('WK-13 an issue in progress without the template headings is refused', () => {
    refuses(
      openTree({ [ISSUE]: '# X\n\n**State:** In progress\n\n## Outcome\n' }),
      /WK-13.*Footprint/,
    );
  });

  test('WK-13 a proposed issue needs no template headings', () => {
    passes(openTree({ [ISSUE]: '# X\n\n**State:** Proposed\n' }));
  });

  /** The issue names the branch, and main has moved on since `change/x` was merged into it. */
  const merged = (state: string, branch: string) => {
    const made = openTree({
      [ISSUE]: issueRecord(state, `**Branch:** \`${branch}\`\n`),
    });
    made.commit();
    made.git('branch', 'change/x');
    made.git('commit', '--allow-empty', '-m', 'later');
    return made;
  };

  test('WK-14 an issue whose merged branch is not closed is refused', () => {
    refuses(merged('In progress', 'change/x'), /WK-14.*change\/x/);
  });

  test.each([
    ['a closed issue', 'Done', 'change/x'],
    ['a branch that does not exist', 'In progress', 'change/unknown'],
  ])('WK-14 %s is not refused', (_, state, branch) => {
    passes(merged(state, branch));
  });

  test.each([
    ['older than 30 days', '# Status\n\n**As of:** 2026-11-01\n'],
    ['without an As of line', '# Status\n'],
  ])('WK-15 a STATUS.md %s is refused', (_, status) => {
    refuses(openTree({ 'STATUS.md': status }), /WK-15/);
  });
});
