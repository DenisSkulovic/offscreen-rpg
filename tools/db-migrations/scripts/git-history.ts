import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import path from 'node:path';

import { z } from 'zod';

const repoRoot = path.resolve(import.meta.dirname, '../../..');

export const JOURNAL_GIT_PATH =
  'packages/foundation/db/migrations/meta/_journal.json';
export const MIGRATIONS_GIT_PREFIX = 'packages/foundation/db/migrations';

export const journalEntrySchema = z.object({
  idx: z.number(),
  version: z.string(),
  when: z.number(),
  tag: z.string(),
  breakpoints: z.boolean(),
});
export type JournalEntry = z.infer<typeof journalEntrySchema>;
const journalSchema = z.object({ entries: z.array(journalEntrySchema) });

export interface GitResult {
  readonly ok: boolean;
  readonly stdout: string;
  readonly stderr: string;
  readonly status: number;
}
export type RunGit = (args: string[]) => GitResult;

/** Why git could not answer. */
export interface Refusal {
  readonly ok: false;
  readonly reason: string;
}

/** What `execFileSync` throws when git fails; without a status, git did not run to its end. */
const failedRunSchema = z.object({
  stdout: z.string().catch(''),
  stderr: z.string().catch(''),
  status: z.number().catch(1),
});

export function journalEntryEqual(a: JournalEntry, b: JournalEntry): boolean {
  return (
    a.idx === b.idx &&
    a.version === b.version &&
    a.when === b.when &&
    a.tag === b.tag &&
    a.breakpoints === b.breakpoints
  );
}

export function migrationSqlGitPath(tag: string): string {
  return `${MIGRATIONS_GIT_PREFIX}/${tag}.sql`;
}

export function snapshotGitPath(idx: number): string {
  return `${MIGRATIONS_GIT_PREFIX}/meta/${String(idx).padStart(4, '0')}_snapshot.json`;
}

export function rejectOptionLikeRef(ref: string): boolean {
  return ref.startsWith('-');
}

export function sha256Hex(bytes: string | Buffer): string {
  return createHash('sha256').update(bytes).digest('hex');
}

export function parseJournalEntries(text: string): JournalEntry[] {
  const journal = journalSchema.safeParse(JSON.parse(text));
  if (!journal.success) {
    throw new Error('invalid migration journal shape', {
      cause: journal.error,
    });
  }
  return journal.data.entries;
}

export function defaultRunGit(cwd = repoRoot): RunGit {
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
      return { ok: false, ...failedRunSchema.parse(error) };
    }
  };
}

export function resolveCommit(
  ref: string,
  runGit: RunGit,
): { ok: true; sha: string } | Refusal {
  if (rejectOptionLikeRef(ref)) {
    return { ok: false, reason: `refusing option-like git ref: ${ref}` };
  }
  const verified = runGit(['rev-parse', '--verify', `${ref}^{commit}`]);
  if (!verified.ok) {
    return { ok: false, reason: `unresolved git ref: ${ref}` };
  }
  return { ok: true, sha: verified.stdout.trim() };
}

export function gitShowText(
  sha: string,
  gitPath: string,
  runGit: RunGit,
): { ok: true; text: string } | Refusal {
  const result = runGit(['show', `${sha}:${gitPath}`]);
  if (!result.ok) {
    return { ok: false, reason: `missing ${gitPath} at ${sha.slice(0, 12)}` };
  }
  return { ok: true, text: result.stdout };
}
