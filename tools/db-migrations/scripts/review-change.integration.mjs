// The migration review through real git, on a repository of its own.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, it } from 'node:test';

import { defaultRunGit } from './git-history.mjs';
import { reviewMigrationChange } from './review-change.mjs';

const TAG = '0000_tiny_pandemic';

// Git exports GIT_DIR and friends to hooks, and a hook may run these tests: without this the
// fixture's git calls would act on the enclosing repository.
delete process.env.GIT_DIR;
delete process.env.GIT_WORK_TREE;
delete process.env.GIT_INDEX_FILE;
delete process.env.GIT_COMMON_DIR;

describe('reviewMigrationChange against a git fixture', () => {
  it('compares main to HEAD without refusal when history unchanged', () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'review-change-'));
    try {
      const git = (/** @type {string[]} */ ...args) =>
        execFileSync(
          'git',
          [
            '-c',
            'user.name=fixture',
            '-c',
            'user.email=fixture@example.invalid',
            '-c',
            'commit.gpgsign=false',
            ...args,
          ],
          { cwd: dir, stdio: 'ignore', env: { PATH: process.env.PATH } },
        );
      const migrations = path.join(dir, 'packages/foundation/db/migrations');
      mkdirSync(path.join(migrations, 'meta'), { recursive: true });
      writeFileSync(
        path.join(migrations, 'meta/_journal.json'),
        JSON.stringify({
          version: '7',
          dialect: 'postgresql',
          entries: [
            { idx: 0, version: '7', when: 1, tag: TAG, breakpoints: true },
          ],
        }),
      );
      writeFileSync(
        path.join(migrations, `${TAG}.sql`),
        'CREATE TABLE one ();',
      );
      writeFileSync(path.join(migrations, 'meta/0000_snapshot.json'), '{}');
      git('init', '-q', '-b', 'main');
      git('add', '.');
      git('commit', '-q', '-m', 'base');
      writeFileSync(path.join(dir, 'other.txt'), 'unrelated change');
      git('add', '.');
      git('commit', '-q', '-m', 'head');

      const result = reviewMigrationChange({
        base: 'main',
        head: 'HEAD',
        runGit: defaultRunGit(dir),
      });
      assert.equal(result.exitCode, 0);
      assert.equal(result.historyOk, true);
      assert.ok(result.baseSha);
      assert.ok(result.headSha);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
