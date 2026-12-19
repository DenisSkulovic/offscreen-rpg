import {
  MIGRATIONS_GIT_PREFIX,
  gitShowBytes,
  journalEntryEqual,
  migrationSqlGitPath,
  sha256Hex,
} from './git-history.mjs';
import { reviewNewMigrationSql } from './migration-hints.mjs';
import path from 'node:path';

/** @typedef {import('./migration-hints.mjs').NewMigrationReview} NewMigrationReview */

/** Refusals for removed or rewritten journal entries. */
export function checkPriorEntries(baseEntries, headEntries) {
  const refusals = [];
  if (headEntries.length < baseEntries.length) {
    refusals.push(
      `removed journal entries: base has ${baseEntries.length}, head has ${headEntries.length}`,
    );
  }
  const sharedCount = Math.min(baseEntries.length, headEntries.length);
  for (let i = 0; i < sharedCount; i += 1) {
    if (!journalEntryEqual(baseEntries[i], headEntries[i])) {
      refusals.push(
        `rewritten journal entry at idx ${baseEntries[i].idx}: tag ${baseEntries[i].tag}`,
      );
    }
  }
  return refusals;
}

/** Refusals for prior migration SQL that is missing, removed or rewritten. */
export function checkPriorSql(baseEntries, { baseSha, headSha, runGit }) {
  const refusals = [];
  for (const entry of baseEntries) {
    const sqlPath = migrationSqlGitPath(entry.tag);
    const baseSql = gitShowBytes(baseSha, sqlPath, runGit);
    const headSql = gitShowBytes(headSha, sqlPath, runGit);
    if (!baseSql.ok) {
      refusals.push(`missing prior migration SQL at base: ${sqlPath}`);
    } else if (!headSql.ok) {
      refusals.push(`removed prior migration SQL: ${sqlPath}`);
    } else if (sha256Hex(baseSql.bytes) !== sha256Hex(headSql.bytes)) {
      refusals.push(`rewritten prior migration SQL: ${sqlPath}`);
    }
  }
  return refusals;
}

function expectedAppendedIdx(i, baseEntries, headEntries) {
  if (i !== baseEntries.length) return headEntries[i - 1].idx + 1;
  return baseEntries.length === 0 ? 0 : baseEntries.at(-1).idx + 1;
}

/** Review the journal entries appended after base: index continuity and SQL. */
export function reviewAppendedEntries(
  baseEntries,
  headEntries,
  { headSha, runGit },
) {
  const refusals = [];
  /** @type {NewMigrationReview[]} */
  const newMigrations = [];
  for (let i = baseEntries.length; i < headEntries.length; i += 1) {
    const entry = headEntries[i];
    const expectedIdx = expectedAppendedIdx(i, baseEntries, headEntries);
    if (entry.idx !== expectedIdx) {
      refusals.push(
        `appended journal idx discontinuity at tag ${entry.tag}: expected ${expectedIdx}, got ${entry.idx}`,
      );
    }
    const sqlPath = migrationSqlGitPath(entry.tag);
    const headSql = gitShowBytes(headSha, sqlPath, runGit);
    if (!headSql.ok) {
      refusals.push(`missing SQL for journaled migration: ${sqlPath}`);
    } else {
      newMigrations.push(
        reviewNewMigrationSql(
          headSql.bytes.toString('utf8'),
          entry.idx,
          entry.tag,
          sha256Hex(headSql.bytes),
        ),
      );
    }
  }
  return { refusals, newMigrations };
}

/** The `.sql` file in the migrations folder a diff line names, or null. */
function diffSqlFile(line) {
  const parts = line.split('\t');
  const filePath = parts.at(-1);
  if (!filePath || !filePath.endsWith('.sql')) return null;
  const rel = filePath.startsWith(`${MIGRATIONS_GIT_PREFIX}/`)
    ? filePath.slice(MIGRATIONS_GIT_PREFIX.length + 1)
    : path.basename(filePath);
  if (rel.includes('/')) return null;
  return { status: parts[0], filePath, tag: rel.replace(/\.sql$/u, '') };
}

/** Refusals for SQL files the diff adds without a journal entry or deletes. */
export function checkDiffedSql(diffOutput, appendedTags, baseEntries) {
  const refusals = [];
  const lines = diffOutput
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);
  for (const line of lines) {
    const file = diffSqlFile(line);
    if (!file) continue;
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
