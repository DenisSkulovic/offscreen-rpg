import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { describe, it } from 'vitest';

import {
  buildManualChecklist,
  collectLexicalHintCategories,
  reviewNewMigrationSql,
} from './migration-hints.ts';
import type { GitResult } from './git-history.ts';
import { printReviewResult } from './review-output.ts';
import { reviewMigrationChange, runCli } from './review-change.ts';
import { must } from '../test/fixtures/must.ts';

interface FakeGit {
  readonly refs?: Readonly<Record<string, string>>;
  readonly ancestor?: boolean;
  readonly nameStatusLines?: readonly string[];
}

/** Git over `blobs`, the content of each file by `sha:path`. */
function createFakeRunGit(
  blobs: Readonly<Record<string, string>>,
  config: FakeGit = {},
): (args: string[]) => GitResult {
  const refs: Record<string, string> = {
    HEAD: 'headsha',
    main: 'basesha',
    basesha: 'basesha',
    headsha: 'headsha',
    ...config.refs,
  };
  const ancestor = config.ancestor ?? true;
  const nameStatusLines = config.nameStatusLines ?? [];

  return (args) => {
    if (args[0] === 'rev-parse' && args[1] === '--verify') {
      const raw = args[2] ?? '';
      const ref = raw.replace(/\^\{commit\}$/u, '');
      if (ref.startsWith('-')) {
        return { ok: false, stdout: '', stderr: 'invalid ref', status: 128 };
      }
      const sha = refs[ref] ?? refs[raw];
      if (!sha) {
        return { ok: false, stdout: '', stderr: 'bad ref', status: 128 };
      }
      return { ok: true, stdout: `${sha}\n`, stderr: '', status: 0 };
    }
    if (args[0] === 'merge-base' && args[1] === '--is-ancestor') {
      if (!ancestor) {
        return { ok: false, stdout: '', stderr: '', status: 1 };
      }
      return { ok: true, stdout: '', stderr: '', status: 0 };
    }
    if (args[0] === 'show') {
      const spec = args[1] ?? '';
      const content = blobs[spec];
      if (content === undefined) {
        return { ok: false, stdout: '', stderr: 'missing', status: 128 };
      }
      return { ok: true, stdout: content, stderr: '', status: 0 };
    }
    if (args[0] === 'diff' && args[1] === '--name-status') {
      const body = nameStatusLines.join('\n');
      return {
        ok: true,
        stdout: body ? `${body}\n` : '',
        stderr: '',
        status: 0,
      };
    }
    return {
      ok: false,
      stdout: '',
      stderr: `unexpected ${args.join(' ')}`,
      status: 1,
    };
  };
}

function journal(entries: readonly object[]) {
  return JSON.stringify({
    version: '7',
    dialect: 'postgresql',
    entries,
  });
}

function sqlDigest(sql: string) {
  return createHash('sha256').update(sql).digest('hex');
}

const entry0 = {
  idx: 0,
  version: '7',
  when: 1,
  tag: '0000_tiny_pandemic',
  breakpoints: true,
};
const entry1 = {
  idx: 1,
  version: '7',
  when: 2,
  tag: '0001_lumpy_menace',
  breakpoints: true,
};
const entry2 = {
  idx: 2,
  version: '7',
  when: 3,
  tag: '0002_fair_magus',
  breakpoints: true,
};

const baseSql0 = 'CREATE TABLE one ();';
const baseSql1 = 'CREATE TABLE two ();';
const baseSql2 = 'CREATE TABLE three ();';

function unchangedFixtures() {
  const j = journal([entry0, entry1]);
  return {
    blobs: {
      'basesha:packages/foundation/db/migrations/meta/_journal.json': j,
      'headsha:packages/foundation/db/migrations/meta/_journal.json': j,
      'basesha:packages/foundation/db/migrations/0000_tiny_pandemic.sql':
        baseSql0,
      'headsha:packages/foundation/db/migrations/0000_tiny_pandemic.sql':
        baseSql0,
      'basesha:packages/foundation/db/migrations/0001_lumpy_menace.sql':
        baseSql1,
      'headsha:packages/foundation/db/migrations/0001_lumpy_menace.sql':
        baseSql1,
      'headsha:packages/foundation/db/migrations/meta/0001_snapshot.json': '{}',
    },
    runGit: createFakeRunGit(
      {
        'basesha:packages/foundation/db/migrations/meta/_journal.json': j,
        'headsha:packages/foundation/db/migrations/meta/_journal.json': j,
        'basesha:packages/foundation/db/migrations/0000_tiny_pandemic.sql':
          baseSql0,
        'headsha:packages/foundation/db/migrations/0000_tiny_pandemic.sql':
          baseSql0,
        'basesha:packages/foundation/db/migrations/0001_lumpy_menace.sql':
          baseSql1,
        'headsha:packages/foundation/db/migrations/0001_lumpy_menace.sql':
          baseSql1,
        'headsha:packages/foundation/db/migrations/meta/0001_snapshot.json':
          '{}',
      },
      { refs: { basesha: 'basesha', headsha: 'headsha' } },
    ),
  };
}

const HEAD = 'headsha:packages/foundation/db/migrations/meta/_journal.json';

/** Why there was no review, or nothing when there was one. */
const reasonOf = (result: ReturnType<typeof reviewMigrationChange>) =>
  'unavailable' in result ? result.unavailable : '';

describe('reviewMigrationChange', () => {
  it('MIG-10 accepts unchanged migration history', () => {
    const { runGit } = unchangedFixtures();
    const result = reviewMigrationChange({
      base: 'main',
      head: 'HEAD',
      runGit,
    });
    assert.equal(result.historyOk, true);
    assert.equal(result.exitCode, 0);
    assert.equal(result.newMigrations.length, 0);
    assert.equal(result.refusals.length, 0);
  });

  it('MIG-11 MIG-14 accepts a valid appended migration with matching SQL', () => {
    const baseJournal = journal([entry0, entry1]);
    const headJournal = journal([entry0, entry1, entry2]);
    const newSql = baseSql2;
    const runGit = createFakeRunGit(
      {
        'basesha:packages/foundation/db/migrations/meta/_journal.json':
          baseJournal,
        'headsha:packages/foundation/db/migrations/meta/_journal.json':
          headJournal,
        'basesha:packages/foundation/db/migrations/0000_tiny_pandemic.sql':
          baseSql0,
        'headsha:packages/foundation/db/migrations/0000_tiny_pandemic.sql':
          baseSql0,
        'basesha:packages/foundation/db/migrations/0001_lumpy_menace.sql':
          baseSql1,
        'headsha:packages/foundation/db/migrations/0001_lumpy_menace.sql':
          baseSql1,
        'headsha:packages/foundation/db/migrations/0002_fair_magus.sql': newSql,
        'headsha:packages/foundation/db/migrations/meta/0002_snapshot.json':
          '{}',
      },
      {
        nameStatusLines: [
          'A\tpackages/foundation/db/migrations/0002_fair_magus.sql',
        ],
      },
    );
    const result = reviewMigrationChange({
      base: 'basesha',
      head: 'headsha',
      runGit,
    });
    assert.equal(result.historyOk, true);
    assert.equal(result.newMigrations.length, 1);
    const added = must(result.newMigrations[0]);
    assert.equal(added.tag, '0002_fair_magus');
    assert.equal(added.sqlSha256, sqlDigest(newSql));
    assert.equal(added.hintCategories.length, 0);
    assert.match(added.lexicalRiskNote, /not classify.*safe/i);
  });

  it('MIG-10 refuses rewritten historical journal entries', () => {
    const baseJournal = journal([entry0, entry1]);
    const mutated = { ...entry1, when: 99 };
    const headJournal = journal([entry0, mutated]);
    const runGit = createFakeRunGit({
      'basesha:packages/foundation/db/migrations/meta/_journal.json':
        baseJournal,
      'headsha:packages/foundation/db/migrations/meta/_journal.json':
        headJournal,
      'basesha:packages/foundation/db/migrations/0000_tiny_pandemic.sql':
        baseSql0,
      'headsha:packages/foundation/db/migrations/0000_tiny_pandemic.sql':
        baseSql0,
      'basesha:packages/foundation/db/migrations/0001_lumpy_menace.sql':
        baseSql1,
      'headsha:packages/foundation/db/migrations/0001_lumpy_menace.sql':
        baseSql1,
    });
    const result = reviewMigrationChange({
      base: 'basesha',
      head: 'headsha',
      runGit,
    });
    assert.equal(result.historyOk, false);
    assert.ok(
      result.refusals.some((r) => r.includes('rewritten journal entry')),
    );
  });

  it('MIG-10 refuses rewritten historical SQL bytes', () => {
    const j = journal([entry0, entry1]);
    const runGit = createFakeRunGit({
      'basesha:packages/foundation/db/migrations/meta/_journal.json': j,
      'headsha:packages/foundation/db/migrations/meta/_journal.json': j,
      'basesha:packages/foundation/db/migrations/0000_tiny_pandemic.sql':
        baseSql0,
      'headsha:packages/foundation/db/migrations/0000_tiny_pandemic.sql':
        baseSql0,
      'basesha:packages/foundation/db/migrations/0001_lumpy_menace.sql':
        baseSql1,
      'headsha:packages/foundation/db/migrations/0001_lumpy_menace.sql': `${baseSql1}\n-- touched`,
    });
    const result = reviewMigrationChange({
      base: 'basesha',
      head: 'headsha',
      runGit,
    });
    assert.equal(result.historyOk, false);
    assert.ok(
      result.refusals.some((r) => r.includes('rewritten prior migration SQL')),
    );
  });

  it('MIG-11 refuses missing SQL for journaled append and orphan new SQL files', () => {
    const baseJournal = journal([entry0]);
    const headJournal = journal([entry0, entry1]);
    const runGit = createFakeRunGit(
      {
        'basesha:packages/foundation/db/migrations/meta/_journal.json':
          baseJournal,
        'headsha:packages/foundation/db/migrations/meta/_journal.json':
          headJournal,
        'basesha:packages/foundation/db/migrations/0000_tiny_pandemic.sql':
          baseSql0,
        'headsha:packages/foundation/db/migrations/0000_tiny_pandemic.sql':
          baseSql0,
      },
      {
        nameStatusLines: [
          'A\tpackages/foundation/db/migrations/0001_lumpy_menace.sql',
          'A\tpackages/foundation/db/migrations/0099_orphan.sql',
        ],
      },
    );
    const result = reviewMigrationChange({
      base: 'basesha',
      head: 'headsha',
      runGit,
    });
    assert.equal(result.historyOk, false);
    assert.ok(
      result.refusals.some((r) => r.includes('missing SQL for journaled')),
    );
    assert.ok(
      result.refusals.some((r) => r.includes('unjournaled new migration SQL')),
    );
  });

  it('MIG-24 refuses a shorter journal and says how many entries each has', () => {
    const { blobs } = unchangedFixtures();
    const result = reviewMigrationChange({
      base: 'basesha',
      head: 'headsha',
      runGit: createFakeRunGit({ ...blobs, [HEAD]: journal([entry0]) }),
    });
    assert.equal(result.exitCode, 1);
    assert.match(result.refusals.join('\n'), /base has 2, head has 1/);
  });

  it('MIG-10 names a migration whose SQL is missing', () => {
    const { blobs } = unchangedFixtures();
    const sql =
      'packages/foundation/db/migrations/0001_lumpy_menace.sql' as const;
    const { [`headsha:${sql}` as const]: _removed, ...rest } = blobs;
    const result = reviewMigrationChange({
      base: 'basesha',
      head: 'headsha',
      runGit: createFakeRunGit(rest),
    });
    assert.equal(result.exitCode, 1);
    assert.deepEqual(result.refusals, [`removed prior migration SQL: ${sql}`]);
  });

  it('MIG-19 only asks Git to read, accepted or refused', () => {
    const { blobs } = unchangedFixtures();
    const asked = new Set<string | undefined>();
    const review = (files: Readonly<Record<string, string>>) => {
      const git = createFakeRunGit(files);
      return reviewMigrationChange({
        base: 'basesha',
        head: 'headsha',
        runGit: (args) => {
          asked.add(args[0]);
          return git(args);
        },
      }).exitCode;
    };
    assert.equal(review(blobs), 0);
    assert.equal(review({ ...blobs, [HEAD]: journal([entry0]) }), 1);
    assert.deepEqual([...asked].sort(), [
      'diff',
      'merge-base',
      'rev-parse',
      'show',
    ]);
  });

  it.todo(
    'MIG-21 CI reviews a change from its base commit and refuses a rewritten migration',
  );

  it('MIG-11 refuses a gap in the numbers', () => {
    const { blobs } = unchangedFixtures();
    const gap = journal([entry0, entry1, { ...entry2, idx: 5 }]);
    const result = reviewMigrationChange({
      base: 'basesha',
      head: 'headsha',
      runGit: createFakeRunGit({ ...blobs, [HEAD]: gap }),
    });
    assert.equal(result.exitCode, 1);
    assert.match(result.refusals.join('\n'), /idx discontinuity/);
  });

  it('MIG-12 refuses non-ancestor base/head relationship', () => {
    const result = reviewMigrationChange({
      base: 'basesha',
      head: 'headsha',
      runGit: createFakeRunGit(
        {
          'basesha:packages/foundation/db/migrations/meta/_journal.json':
            journal([entry0, entry1]),
          'headsha:packages/foundation/db/migrations/meta/_journal.json':
            journal([entry0, entry1]),
          'basesha:packages/foundation/db/migrations/0000_tiny_pandemic.sql':
            baseSql0,
          'headsha:packages/foundation/db/migrations/0000_tiny_pandemic.sql':
            baseSql0,
          'basesha:packages/foundation/db/migrations/0001_lumpy_menace.sql':
            baseSql1,
          'headsha:packages/foundation/db/migrations/0001_lumpy_menace.sql':
            baseSql1,
          'headsha:packages/foundation/db/migrations/meta/0001_snapshot.json':
            '{}',
        },
        { ancestor: false },
      ),
    });
    assert.equal(result.exitCode, 2);
    assert.match(reasonOf(result), /not an ancestor/);
  });

  it('MIG-12 refuses unresolved refs and option-like refs', () => {
    const runGit = createFakeRunGit({});
    const missing = reviewMigrationChange({
      base: 'missing-ref',
      head: 'HEAD',
      runGit,
    });
    assert.equal(missing.exitCode, 2);
    assert.match(reasonOf(missing), /unresolved git ref/);

    const option = reviewMigrationChange({
      base: '--dry-run',
      head: 'HEAD',
      runGit,
    });
    assert.equal(option.exitCode, 2);
    assert.match(reasonOf(option), /option-like/);
  });

  it('MIG-16 reports missing terminal snapshot as warning only', () => {
    const j = journal([entry0, entry1]);
    const runGit = createFakeRunGit({
      'basesha:packages/foundation/db/migrations/meta/_journal.json': j,
      'headsha:packages/foundation/db/migrations/meta/_journal.json': j,
      'basesha:packages/foundation/db/migrations/0000_tiny_pandemic.sql':
        baseSql0,
      'headsha:packages/foundation/db/migrations/0000_tiny_pandemic.sql':
        baseSql0,
      'basesha:packages/foundation/db/migrations/0001_lumpy_menace.sql':
        baseSql1,
      'headsha:packages/foundation/db/migrations/0001_lumpy_menace.sql':
        baseSql1,
    });
    const result = reviewMigrationChange({
      base: 'basesha',
      head: 'headsha',
      runGit,
    });
    assert.equal(result.historyOk, true);
    assert.equal(result.warnings.length, 1);
    assert.match(must(result.warnings[0]), /missing terminal snapshot/);
  });
});

describe('lexical review hints', () => {
  it('MIG-13 detects conservative hint categories including comment false positives', () => {
    const sql = `-- DROP TABLE legacy;\nALTER TABLE users ADD COLUMN x int;\nUPDATE users SET x = 1;`;
    const hints = collectLexicalHintCategories(sql);
    assert.ok(hints.includes('DROP'));
    assert.ok(hints.includes('ALTER TABLE'));
    assert.ok(hints.includes('UPDATE'));
  });

  it('MIG-14 never treats empty hints as safe classification', () => {
    const review = reviewNewMigrationSql(
      'SELECT 1;',
      3,
      '0003_plain',
      sqlDigest('SELECT 1;'),
    );
    assert.deepEqual(review.hintCategories, []);
    assert.match(review.lexicalRiskNote, /not classify.*safe/i);
    const checklist = buildManualChecklist([]);
    assert.equal(checklist.expectedVerification, true);
    assert.equal(checklist.compatibility, true);
  });

  it('MIG-13 maps hints to manual checklist topics', () => {
    const review = reviewNewMigrationSql(
      'ALTER TYPE mood RENAME TO temperament;',
      4,
      '0004_type',
      sqlDigest('x'),
    );
    assert.ok(review.hintCategories.includes('ALTER TYPE'));
    assert.equal(review.manualChecklist.lockingTableRewrite, true);
    assert.equal(review.manualChecklist.compatibility, true);
  });
});

describe('review output contract', () => {
  it('uses offscreen.db-migration-review.v1 and omits SQL bodies from JSON', () => {
    const { runGit } = unchangedFixtures();
    const result = reviewMigrationChange({
      base: 'main',
      head: 'HEAD',
      runGit,
    });
    assert.equal(result.schema, 'offscreen.db-migration-review.v1');
    const json = JSON.stringify(result);
    assert.doesNotMatch(json, /CREATE TABLE/);
    assert.doesNotMatch(json, /sqlBody/i);
  });

  it('MIG-16 keeps stable exit codes for warning-only inventory', () => {
    const j = journal([entry0, entry1]);
    const runGit = createFakeRunGit({
      'basesha:packages/foundation/db/migrations/meta/_journal.json': j,
      'headsha:packages/foundation/db/migrations/meta/_journal.json': j,
      'basesha:packages/foundation/db/migrations/0000_tiny_pandemic.sql':
        baseSql0,
      'headsha:packages/foundation/db/migrations/0000_tiny_pandemic.sql':
        baseSql0,
      'basesha:packages/foundation/db/migrations/0001_lumpy_menace.sql':
        baseSql1,
      'headsha:packages/foundation/db/migrations/0001_lumpy_menace.sql':
        baseSql1,
    });
    const result = reviewMigrationChange({
      base: 'basesha',
      head: 'headsha',
      runGit,
    });
    assert.equal(result.exitCode, 0);
    assert.equal(result.warnings.length, 1);
  });

  it('MIG-13 human output reports hints without printing SQL bodies', () => {
    const sql = 'DROP TABLE demo;';
    const logs: string[] = [];
    const originalLog = console.log;
    console.log = (...args: unknown[]) => {
      logs.push(args.join(' '));
    };
    try {
      printReviewResult({
        schema: 'offscreen.db-migration-review.v1',
        baseRef: 'main',
        headRef: 'HEAD',
        baseSha: 'abc',
        headSha: 'def',
        historyOk: true,
        refusals: [],
        warnings: [],
        priorEntryCount: 1,
        headEntryCount: 2,
        newMigrations: [
          reviewNewMigrationSql(sql, 1, '0001_drop', sqlDigest(sql)),
        ],
        lexicalHeuristicNotice: 'notice',
        exitCode: 0,
      });
    } finally {
      console.log = originalLog;
    }
    const joined = logs.join('\n');
    assert.match(joined, /DROP/);
    assert.doesNotMatch(joined, /DROP TABLE demo/);
  });
});

describe('review-change CLI', () => {
  it('MIG-12 returns usage exit when --base is missing', () => {
    assert.equal(runCli([]), 2);
  });

  it('MIG-12 returns usage exit when --head has no ref', () => {
    assert.equal(runCli(['--base', 'main', '--head']), 2);
  });
});
