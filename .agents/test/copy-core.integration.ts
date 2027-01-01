// Makes real copies of the general files in temporary Git repositories and runs their tests there.
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import {
  appendFileSync,
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, test } from 'vitest';
import { z } from 'zod';

import { partOf } from '../tools/parts.ts';

const ROOT = path.resolve(import.meta.dirname, '../..');
const PAGE = '.agents/project/PROJECT.md';
/** In two pieces, because this file is copied too and may not hold the word. */
const PRODUCT = ['Ac', 'me'].join('');
/** What this file reads of the report that Vitest writes. */
const REPORT = z.object({
  numTotalTests: z.number(),
  testResults: z.array(
    z.object({
      assertionResults: z.array(
        z.object({
          title: z.string(),
          status: z.string(),
          failureMessages: z.array(z.string()),
        }),
      ),
    }),
  ),
});
const folder = mkdtempSync(path.join(tmpdir(), 'copy-core-'));
afterAll(() => {
  rmSync(folder, { recursive: true, force: true });
});

/** This repository's agent files as they stand, committed: the command copies only what is. */
const SOURCE = path.join(folder, 'source');

const git = (cwd: string, ...args: readonly string[]): string =>
  execFileSync(
    'git',
    ['-c', 'user.name=Test', '-c', 'user.email=test@example.invalid', ...args],
    { cwd, encoding: 'utf8' },
  ).trim();

/** An empty repository that has the packages the tests need. */
function repository(name: string): string {
  const root = path.join(folder, name);
  git(folder, 'init', '--quiet', root);
  symlinkSync(path.join(ROOT, 'node_modules'), path.join(root, 'node_modules'));
  writeFileSync(path.join(root, '.gitignore'), 'node_modules\n');
  writeFileSync(path.join(root, 'package.json'), '{}\n');
  commit(root);
  return root;
}

function commit(root: string): void {
  git(root, 'add', '--all');
  git(root, 'commit', '--quiet', '--no-verify', '--message', 'state');
}

const list = (root: string, ...options: readonly string[]): string[] =>
  git(root, 'ls-files', '-z', ...options)
    .split('\0')
    .filter(Boolean);

beforeAll(() => {
  repository('source');
  for (const file of list(ROOT, '--cached', '--others', '--exclude-standard')) {
    if (partOf(file) !== 'outside' && existsSync(path.join(ROOT, file))) {
      cpSync(path.join(ROOT, file), path.join(SOURCE, file));
    }
  }
  commit(SOURCE);
});

const copy = (target: string, ...options: readonly string[]) =>
  spawnSync(
    process.execPath,
    [path.join(SOURCE, '.agents/tools/copy-core.ts'), target, ...options],
    { encoding: 'utf8' },
  );

/** Fills in the one answer without which the tests cannot judge a copy. */
function nameProduct(root: string): void {
  const page = path.join(root, PAGE);
  const [before = '', after = ''] = readFileSync(page, 'utf8').split(
    /(?<=^## Product words\n)[\s\S]*?(?=^## )/m,
  );
  writeFileSync(page, `${before}\n\`${PRODUCT}\`\n\n${after}`);
}

/** The statements that fail in a repository, and what the run printed. */
function check(root: string): { failed: string[]; output: string } {
  const { stdout, stderr } = spawnSync(
    path.join(root, 'node_modules/.bin/vitest'),
    [
      'run',
      '--config',
      '.agents/tools/vitest.config.ts',
      '--reporter=json',
      '--outputFile=report.json',
    ],
    {
      cwd: root,
      encoding: 'utf8',
      env: { PATH: process.env.PATH, HOME: process.env.HOME },
    },
  );
  const file = path.join(root, 'report.json');
  assert.ok(existsSync(file), `the tests did not run: ${stdout}${stderr}`);
  const { numTotalTests, testResults } = REPORT.parse(
    JSON.parse(readFileSync(file, 'utf8')),
  );
  assert.ok(numTotalTests > 30, `only ${String(numTotalTests)} tests ran`);
  const failures = testResults
    .flatMap(({ assertionResults }) => assertionResults)
    .filter(({ status }) => status === 'failed');
  return {
    failed: failures.map(({ title }) => /^AH-\d+/.exec(title)?.[0] ?? title),
    output: failures.flatMap((test) => test.failureMessages).join('\n'),
  };
}

/** A copy as its new owner has it after the first answer, made before the cases. */
function filledIn(name: string, ...options: readonly string[]): string {
  const root = repository(name);
  const { status, stderr } = copy(root, ...options);
  assert.equal(status, 0, stderr);
  nameProduct(root);
  return root;
}

describe('A copy', () => {
  const made = { core: '', stacks: '', broken: '' };
  beforeAll(() => {
    made.core = filledIn('core');
    made.stacks = filledIn('stacks', '--with-stacks');
    made.broken = filledIn('broken', '--with-stacks');
  });

  test.each(['core', 'stacks'] as const)(
    'AH-55 of %s passes its own tests',
    (name) => {
      const { failed, output } = check(made[name]);
      assert.deepEqual(failed, [], output);
    },
  );

  test('AH-55 fails on a dead link, a forbidden link, a product word and a replaced rule without a reason', () => {
    const root = made.broken;
    writeFileSync(path.join(root, 'OUTSIDE.md'), '# Outside\n');
    appendFileSync(
      path.join(root, '.agents/rules/testing.md'),
      `\n[Dead](nowhere.md), [forbidden](../../OUTSIDE.md), ${PRODUCT}.\n`,
    );
    appendFileSync(
      path.join(root, '.agents/stacks/postgres/sql.md'),
      '\n[Forbidden](../../../OUTSIDE.md).\n',
    );
    const page = path.join(root, PAGE);
    writeFileSync(
      page,
      readFileSync(page, 'utf8').replace(
        /(?<=^## Replaced rules\n)[\s\S]*?(?=^## )/m,
        '\n| Rule | Ours | Reason |\n| --- | --- | --- |\n| [SQL](../rules/testing.md) | [Ours](PROJECT.md) | |\n\n',
      ),
    );
    const { failed } = check(root);
    assert.deepEqual([...new Set(failed)].sort(), [
      'AH-4',
      'AH-48',
      'AH-49',
      'AH-51',
      'AH-53',
    ]);
  });
});

describe('The command', () => {
  test.each([
    ['core alone', [], ['core']],
    ['core and the stacks', ['--with-stacks'], ['core', 'stack']],
  ])(
    'AH-60 copies %s and names the commit they come from',
    (name, options, parts) => {
      const root = repository(name.replaceAll(' ', '-'));
      const { status, stderr } = copy(root, ...options);
      assert.equal(status, 0, stderr);
      assert.deepEqual(
        list(root, '--others', '--exclude-standard').sort(),
        [
          ...list(SOURCE).filter((file) => parts.includes(partOf(file))),
          PAGE,
        ].sort(),
      );
      assert.ok(
        readFileSync(path.join(root, PAGE), 'utf8').includes(
          git(SOURCE, 'rev-parse', 'HEAD'),
        ),
      );
    },
  );

  test('AH-60 a second copy brings core up to date and leaves the project folder alone', () => {
    const root = repository('twice');
    copy(root);
    writeFileSync(path.join(root, PAGE), 'ours\n');
    writeFileSync(path.join(root, 'AGENTS.md'), 'old\n');
    commit(root);
    const { status, stdout } = copy(root);
    assert.equal(status, 0);
    assert.equal(readFileSync(path.join(root, PAGE), 'utf8'), 'ours\n');
    assert.equal(
      readFileSync(path.join(root, 'AGENTS.md'), 'utf8'),
      readFileSync(path.join(SOURCE, 'AGENTS.md'), 'utf8'),
    );
    assert.ok(stdout.includes(git(SOURCE, 'rev-parse', 'HEAD')));
  });

  test('AH-61 writes nothing over uncommitted changes, outside Git or onto its source', () => {
    const dirty = repository('dirty');
    writeFileSync(path.join(dirty, 'AGENTS.md'), 'not committed\n');
    const plain = mkdtempSync(path.join(folder, 'plain-'));
    for (const [target, reason] of [
      [dirty, /uncommitted changes/],
      [plain, /not the top folder of a Git repository/],
      [path.join(folder, 'missing'), /not the top folder of a Git repository/],
      [SOURCE, /the source itself/],
    ] as const) {
      const { status, stderr } = copy(target);
      assert.equal(status, 1);
      assert.match(stderr, reason);
    }
    assert.equal(
      readFileSync(path.join(dirty, 'AGENTS.md'), 'utf8'),
      'not committed\n',
    );
    assert.deepEqual(readdirSync(dirty).sort(), [
      '.git',
      '.gitignore',
      'AGENTS.md',
      'node_modules',
      'package.json',
    ]);
    assert.deepEqual(readdirSync(plain), []);
  });

  test.each<[string, (root: string, outside: string) => void, RegExp]>([
    [
      'behind a linked folder',
      (root, outside) => {
        mkdirSync(path.join(root, '.claude'));
        symlinkSync(outside, path.join(root, '.claude/skills'));
        commit(root);
      },
      /\.claude\/skills is a symbolic link/,
    ],
    [
      'over a linked file',
      (root, outside) => {
        symlinkSync(
          path.join(outside, 'kept.md'),
          path.join(root, 'CLAUDE.md'),
        );
        commit(root);
      },
      /CLAUDE\.md is a symbolic link/,
    ],
    [
      'over an ignored file',
      (root) => {
        appendFileSync(path.join(root, '.gitignore'), 'CLAUDE.md\n');
        commit(root);
        writeFileSync(path.join(root, 'CLAUDE.md'), 'private\n');
      },
      /CLAUDE\.md is not tracked/,
    ],
    [
      'over an untracked file that Git was told not to show',
      (root) => {
        git(root, 'config', 'status.showUntrackedFiles', 'no');
        writeFileSync(path.join(root, 'CLAUDE.md'), 'private\n');
      },
      /uncommitted changes/,
    ],
    [
      'in the place of a folder',
      (root) => {
        mkdirSync(path.join(root, 'AGENTS.md'));
        writeFileSync(path.join(root, 'AGENTS.md/page.md'), 'theirs\n');
        commit(root);
      },
      /AGENTS\.md is a folder/,
    ],
    [
      'below a file',
      (root) => {
        writeFileSync(path.join(root, 'docs'), 'theirs\n');
        commit(root);
      },
      /docs is a file/,
    ],
  ])('AH-61 writes nothing %s', (name, prepare, reason) => {
    const root = repository(name.replaceAll(' ', '-'));
    const outside = mkdtempSync(path.join(folder, 'outside-'));
    writeFileSync(path.join(outside, 'kept.md'), 'theirs\n');
    prepare(root, outside);
    const before = list(root, '--cached', '--others');
    const { status, stderr } = copy(root);
    assert.equal(status, 1);
    assert.match(stderr, reason);
    assert.deepEqual(list(root, '--cached', '--others'), before);
    assert.deepEqual(readdirSync(outside), ['kept.md']);
    if (name.includes('ignored') || name.includes('untracked')) {
      assert.equal(
        readFileSync(path.join(root, 'CLAUDE.md'), 'utf8'),
        'private\n',
      );
    }
  });

  test('AH-61 writes nothing while a file to copy is not committed at the source', () => {
    const root = repository('early');
    const draft = path.join(SOURCE, '.agents/rules/draft.md');
    writeFileSync(draft, 'not committed\n');
    try {
      const { status, stderr } = copy(root);
      assert.equal(status, 1);
      assert.match(stderr, /\.agents\/rules\/draft\.md is not committed/);
      assert.ok(!existsSync(path.join(root, 'AGENTS.md')));
    } finally {
      rmSync(draft);
    }
  });
});
