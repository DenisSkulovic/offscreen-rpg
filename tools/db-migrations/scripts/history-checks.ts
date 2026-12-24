import path from 'node:path';

import {
  MIGRATIONS_GIT_PREFIX,
  gitShowText,
  journalEntryEqual,
  migrationSqlGitPath,
  sha256Hex,
  type JournalEntry,
  type RunGit,
} from './git-history.ts';
import {
  reviewNewMigrationSql,
  type NewMigrationReview,
} from './migration-hints.ts';

/** Two resolved commits, and the git that reads them. */
export interface ReviewedRange {
  readonly baseSha: string;
  readonly headSha: string;
  readonly runGit: RunGit;
}

/** Refusals for removed or rewritten journal entries. */
export function checkPriorEntries(
  baseEntries: readonly JournalEntry[],
  headEntries: readonly JournalEntry[],
): string[] {
  const refusals: string[] = [];
  if (headEntries.length < baseEntries.length) {
    refusals.push(
      `removed journal entries: base has ${String(baseEntries.length)}, head has ${String(headEntries.length)}`,
    );
  }
  for (const [at, base] of baseEntries.entries()) {
    const head = headEntries[at];
    if (head && !journalEntryEqual(base, head)) {
      refusals.push(
        `rewritten journal entry at idx ${String(base.idx)}: tag ${base.tag}`,
      );
    }
  }
  return refusals;
}

/** Refusals for prior migration SQL that is missing, removed or rewritten. */
export function checkPriorSql(
  baseEntries: readonly JournalEntry[],
  { baseSha, headSha, runGit }: ReviewedRange,
): string[] {
  const refusals: string[] = [];
  for (const entry of baseEntries) {
    const sqlPath = migrationSqlGitPath(entry.tag);
    const baseSql = gitShowText(baseSha, sqlPath, runGit);
    const headSql = gitShowText(headSha, sqlPath, runGit);
    if (!baseSql.ok) {
      refusals.push(`missing prior migration SQL at base: ${sqlPath}`);
    } else if (!headSql.ok) {
      refusals.push(`removed prior migration SQL: ${sqlPath}`);
    } else if (baseSql.text !== headSql.text) {
      refusals.push(`rewritten prior migration SQL: ${sqlPath}`);
    }
  }
  return refusals;
}

/** Review the journal entries appended after base: index continuity and SQL. */
export function reviewAppendedEntries(
  baseEntries: readonly JournalEntry[],
  headEntries: readonly JournalEntry[],
  { headSha, runGit }: ReviewedRange,
): { refusals: string[]; newMigrations: NewMigrationReview[] } {
  const refusals: string[] = [];
  const newMigrations: NewMigrationReview[] = [];
  let expectedIdx = (baseEntries.at(-1)?.idx ?? -1) + 1;
  for (const entry of headEntries.slice(baseEntries.length)) {
    if (entry.idx !== expectedIdx) {
      refusals.push(
        `appended journal idx discontinuity at tag ${entry.tag}: expected ${String(expectedIdx)}, got ${String(entry.idx)}`,
      );
    }
    expectedIdx = entry.idx + 1;
    const sqlPath = migrationSqlGitPath(entry.tag);
    const headSql = gitShowText(headSha, sqlPath, runGit);
    if (headSql.ok) {
      newMigrations.push(
        reviewNewMigrationSql(
          headSql.text,
          entry.idx,
          entry.tag,
          sha256Hex(headSql.text),
        ),
      );
    } else {
      refusals.push(`missing SQL for journaled migration: ${sqlPath}`);
    }
  }
  return { refusals, newMigrations };
}

/** The `.sql` file in the migrations folder a diff line names, or nothing. */
function diffSqlFile(
  line: string,
): { status: string; filePath: string; tag: string } | undefined {
  const [status = '', ...paths] = line.split('\t');
  const filePath = paths.at(-1) ?? status;
  if (!filePath.endsWith('.sql')) {
    return undefined;
  }
  const rel = filePath.startsWith(`${MIGRATIONS_GIT_PREFIX}/`)
    ? filePath.slice(MIGRATIONS_GIT_PREFIX.length + 1)
    : path.basename(filePath);
  if (rel.includes('/')) {
    return undefined;
  }
  return { status, filePath, tag: rel.replace(/\.sql$/u, '') };
}

/** Refusals for SQL files the diff adds without a journal entry or deletes. */
export function checkDiffedSql(
  diffOutput: string,
  appendedTags: ReadonlySet<string>,
  baseEntries: readonly JournalEntry[],
): string[] {
  const refusals: string[] = [];
  const lines = diffOutput
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line !== '');
  for (const line of lines) {
    const file = diffSqlFile(line);
    if (!file) {
      continue;
    }
    const added = file.status.startsWith('A') || file.status.startsWith('?');
    if (added && !appendedTags.has(file.tag)) {
      refusals.push(`unjournaled new migration SQL: ${file.filePath}`);
    }
    const priorTag = baseEntries.some((entry) => entry.tag === file.tag);
    if (file.status.startsWith('D') && priorTag) {
      refusals.push(`deleted prior migration SQL: ${file.filePath}`);
    }
  }
  return refusals;
}
