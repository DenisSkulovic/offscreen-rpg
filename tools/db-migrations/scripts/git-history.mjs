import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const repoRoot = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '../../..',
);

export const JOURNAL_GIT_PATH =
  'packages/foundation/db/migrations/meta/_journal.json';
export const MIGRATIONS_GIT_PREFIX = 'packages/foundation/db/migrations';

/** @typedef {{ ok: boolean, stdout: string, stderr: string, status: number }} GitResult */

/** @typedef {{ idx: number, version: string, when: number, tag: string, breakpoints: boolean }} JournalEntry */

const ENTRY_FIELDS = ['idx', 'version', 'when', 'tag', 'breakpoints'];

/**
 * @param {JournalEntry} a
 * @param {JournalEntry} b
 */
export function journalEntryEqual(a, b) {
  for (const field of ENTRY_FIELDS) {
    if (a[field] !== b[field]) return false;
  }
  return true;
}

/**
 * @param {string} tag
 */
export function migrationSqlGitPath(tag) {
  return `${MIGRATIONS_GIT_PREFIX}/${tag}.sql`;
}

/**
 * @param {number} idx
 */
export function snapshotGitPath(idx) {
  return `${MIGRATIONS_GIT_PREFIX}/meta/${String(idx).padStart(4, '0')}_snapshot.json`;
}

/**
 * @param {string} ref
 */
export function rejectOptionLikeRef(ref) {
  return ref.startsWith('-');
}

/**
 * @param {string | Buffer} bytes
 */
export function sha256Hex(bytes) {
  return createHash('sha256').update(bytes).digest('hex');
}

/**
 * @param {string} text
 */
export function parseJournal(text) {
  const journal = JSON.parse(text);
  if (!journal || !Array.isArray(journal.entries)) {
    throw new Error('invalid migration journal shape');
  }
  return /** @type {{ version: string, dialect: string, entries: JournalEntry[] }} */ (
    journal
  );
}

/**
 * @param {string} cwd
 * @returns {(args: string[]) => GitResult}
 */
export function defaultRunGit(cwd = repoRoot) {
  return (args) => {
    try {
      const stdout = execFileSync('git', args, {
        cwd,
        encoding: 'utf8',
        stdio: ['ignore', 'pipe', 'pipe'],
        maxBuffer: 16 * 1024 * 1024,
      });
      return { ok: true, stdout, stderr: '', status: 0 };
    } catch (error) {
      const err =
        /** @type {NodeJS.ErrnoException & { status?: number, stdout?: Buffer, stderr?: Buffer }} */ (
          error
        );
      return {
        ok: false,
        stdout: err.stdout ? String(err.stdout) : '',
        stderr: err.stderr ? String(err.stderr) : '',
        status: err.status ?? 1,
        message: err.message,
      };
    }
  };
}

/**
 * @param {string} ref
 * @param {(args: string[]) => GitResult} runGit
 */
export function resolveCommit(ref, runGit) {
  if (rejectOptionLikeRef(ref)) {
    return { ok: false, reason: `refusing option-like git ref: ${ref}` };
  }
  const verified = runGit(['rev-parse', '--verify', `${ref}^{commit}`]);
  if (!verified.ok) {
    return { ok: false, reason: `unresolved git ref: ${ref}` };
  }
  return { ok: true, sha: verified.stdout.trim() };
}

/**
 * @param {string} sha
 * @param {string} gitPath
 * @param {(args: string[]) => GitResult} runGit
 */
export function gitShowBytes(sha, gitPath, runGit) {
  const result = runGit(['show', `${sha}:${gitPath}`]);
  if (!result.ok) {
    return { ok: false, reason: `missing ${gitPath} at ${sha.slice(0, 12)}` };
  }
  return { ok: true, bytes: Buffer.from(result.stdout, 'utf8') };
}
