// Makes real copies of the general files in temporary Git repositories and runs their tests there.
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import {
  appendFileSync,
  existsSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, describe, test } from 'vitest';
import { z } from 'zod';

const SOURCE = path.resolve(import.meta.dirname, '../..');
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
  symlinkSync(
    path.join(SOURCE, 'node_modules'),
    path.join(root, 'node_modules'),
  );
  writeFileSync(path.join(root, '.gitignore'), 'node_modules\n');
  writeFileSync(path.join(root, 'package.json'), '{}\n');
  commit(root);
  return root;
}

function commit(root: string): void {
  git(root, 'add', '--all');
  git(root, 'commit', '--quiet', '--no-verify', '--message', 'state');
}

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

describe('A copy', () => {
  test.each([
    ['without the stacks', []],
    ['with the stacks', ['--with-stacks']],
  ])('AH-55 AH-60 %s passes its own tests', (name, options) => {
    const root = repository(name.replaceAll(' ', '-'));
    const { status, stderr } = copy(root, ...options);
    assert.equal(status, 0, stderr);
    assert.equal(
      existsSync(path.join(root, '.agents/stacks/typescript')),
      options.length > 0,
    );
    assert.doesNotMatch(
      readdirSync(path.join(root, '.agents/skills'))
        .map((skill) =>
          readFileSync(
            path.join(root, '.agents/skills', skill, 'SKILL.md'),
            'utf8',
          ),
        )
        .join(''),
      options.length > 0 ? /^ {2}part: project$/m : /^ {2}part: /m,
    );
    assert.ok(
      readFileSync(path.join(root, PAGE), 'utf8').includes(
        git(SOURCE, 'rev-parse', 'HEAD'),
      ),
    );
    assert.deepEqual(readdirSync(path.join(root, '.agents/project')), [
      'PROJECT.md',
    ]);
    nameProduct(root);
    const { failed, output } = check(root);
    assert.deepEqual(failed, [], output);
  });

  test('AH-55 fails on a dead link, a forbidden link, a product word and a replaced rule without a reason', () => {
    const root = repository('broken');
    copy(root);
    nameProduct(root);
    writeFileSync(path.join(root, 'OUTSIDE.md'), '# Outside\n');
    appendFileSync(
      path.join(root, '.agents/rules/testing.md'),
      `\n[Dead](nowhere.md), [forbidden](../../OUTSIDE.md), ${PRODUCT}.\n`,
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
      'AH-51',
      'AH-53',
    ]);
  });
});

describe('The command', () => {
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

  test('AH-60 writes nothing over uncommitted changes, outside Git or onto its source', () => {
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
});
