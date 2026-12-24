#!/usr/bin/env node
import {
  checkDiffedSql,
  checkPriorEntries,
  checkPriorSql,
  reviewAppendedEntries,
  type ReviewedRange,
} from './history-checks.ts';
import {
  JOURNAL_GIT_PATH,
  MIGRATIONS_GIT_PREFIX,
  defaultRunGit,
  gitShowText,
  parseJournalEntries,
  rejectOptionLikeRef,
  resolveCommit,
  snapshotGitPath,
  type JournalEntry,
  type Refusal,
  type RunGit,
} from './git-history.ts';
import { LEXICAL_HEURISTIC_NOTICE } from './migration-hints.ts';
import {
  printReviewResult,
  type MigrationReview,
  type UnavailableReview,
} from './review-output.ts';

function unavailableResult(
  base: string,
  head: string,
  reason: string,
): UnavailableReview {
  return {
    schema: 'offscreen.db-migration-review.v1',
    baseRef: base,
    headRef: head,
    baseSha: null,
    headSha: null,
    historyOk: false,
    refusals: [],
    warnings: [],
    priorEntryCount: 0,
    headEntryCount: 0,
    newMigrations: [],
    lexicalHeuristicNotice: LEXICAL_HEURISTIC_NOTICE,
    unavailable: reason,
    exitCode: 2,
  };
}

/** Resolve both refs to commits and require base to be an ancestor of head. */
function resolveRange(
  base: string,
  head: string,
  runGit: RunGit,
): ({ ok: true } & ReviewedRange) | Refusal {
  const baseResolved = resolveCommit(base, runGit);
  if (!baseResolved.ok) {
    return baseResolved;
  }
  const headResolved = resolveCommit(head, runGit);
  if (!headResolved.ok) {
    return headResolved;
  }
  const baseSha = baseResolved.sha;
  const headSha = headResolved.sha;
  const ancestor = runGit(['merge-base', '--is-ancestor', baseSha, headSha]);
  if (!ancestor.ok || ancestor.status !== 0) {
    return {
      ok: false,
      reason: `base ${base} is not an ancestor of head ${head}`,
    };
  }
  return { ok: true, baseSha, headSha, runGit };
}

function readJournals({
  baseSha,
  headSha,
  runGit,
}: ReviewedRange):
  | { ok: true; baseEntries: JournalEntry[]; headEntries: JournalEntry[] }
  | Refusal {
  const baseShow = gitShowText(baseSha, JOURNAL_GIT_PATH, runGit);
  if (!baseShow.ok) {
    return baseShow;
  }
  const headShow = gitShowText(headSha, JOURNAL_GIT_PATH, runGit);
  if (!headShow.ok) {
    return headShow;
  }
  try {
    return {
      ok: true,
      baseEntries: parseJournalEntries(baseShow.text),
      headEntries: parseJournalEntries(headShow.text),
    };
  } catch (error) {
    return {
      ok: false,
      reason: error instanceof Error ? error.message : String(error),
    };
  }
}

function terminalSnapshotWarnings(
  headEntries: readonly JournalEntry[],
  { headSha, runGit }: ReviewedRange,
): string[] {
  const finalEntry = headEntries.at(-1);
  if (!finalEntry) {
    return [];
  }
  const snapshotPath = snapshotGitPath(finalEntry.idx);
  if (gitShowText(headSha, snapshotPath, runGit).ok) {
    return [];
  }
  return [
    `missing terminal snapshot ${snapshotPath} for journal idx ${String(finalEntry.idx)} (metadata reconciliation is DBOPS01; not repaired here)`,
  ];
}

export function reviewMigrationChange({
  base,
  head = 'HEAD',
  runGit = defaultRunGit(),
}: {
  readonly base: string;
  readonly head?: string;
  readonly runGit?: RunGit;
}): MigrationReview {
  const range = resolveRange(base, head, runGit);
  if (!range.ok) {
    return unavailableResult(base, head, range.reason);
  }
  const { baseSha, headSha } = range;

  const journals = readJournals(range);
  if (!journals.ok) {
    return unavailableResult(base, head, journals.reason);
  }
  const { baseEntries, headEntries } = journals;

  const appended = reviewAppendedEntries(baseEntries, headEntries, range);
  const diff = runGit([
    'diff',
    '--name-status',
    `${baseSha}..${headSha}`,
    '--',
    `${MIGRATIONS_GIT_PREFIX}/`,
  ]);
  if (!diff.ok) {
    return unavailableResult(
      base,
      head,
      'git diff --name-status failed on migrations folder',
    );
  }
  const appendedTags = new Set(appended.newMigrations.map((item) => item.tag));
  const refusals = [
    ...checkPriorEntries(baseEntries, headEntries),
    ...checkPriorSql(baseEntries, range),
    ...appended.refusals,
    ...checkDiffedSql(diff.stdout, appendedTags, baseEntries),
  ];
  const historyOk = refusals.length === 0;
  return {
    schema: 'offscreen.db-migration-review.v1',
    baseRef: base,
    headRef: head,
    baseSha,
    headSha,
    historyOk,
    refusals,
    warnings: terminalSnapshotWarnings(headEntries, range),
    priorEntryCount: baseEntries.length,
    headEntryCount: headEntries.length,
    newMigrations: appended.newMigrations,
    lexicalHeuristicNotice: LEXICAL_HEURISTIC_NOTICE,
    exitCode: historyOk ? 0 : 1,
  };
}

const USAGE = 'usage: review-change.ts --base <ref> [--head <ref>] [--json]';

interface CliOptions {
  readonly base: string;
  readonly head: string;
  readonly json: boolean;
}

function refuse(message: string): { exit: number } {
  console.error(message);
  return { exit: 2 };
}

/** The options, or the status to exit with when there is nothing to review. */
function parseCliArgs(argv: readonly string[]): CliOptions | { exit: number } {
  let base: string | undefined;
  let head: string | undefined = 'HEAD';
  let json = false;
  const args = argv.values();
  for (const arg of args) {
    if (arg === '--json') {
      json = true;
    } else if (arg === '--base') {
      base = args.next().value;
    } else if (arg === '--head') {
      head = args.next().value;
    } else if (arg === '--help' || arg === '-h') {
      console.log(USAGE);
      return { exit: 0 };
    } else if (arg !== '--') {
      return refuse(`unknown argument: ${arg}`);
    }
  }
  return requireRefs({ base, head, json });
}

function requireRefs({
  base,
  head,
  json,
}: {
  base: string | undefined;
  head: string | undefined;
  json: boolean;
}): CliOptions | { exit: number } {
  if (base === undefined || base === '') {
    return refuse('missing required --base <ref>');
  }
  if (head === undefined) {
    return refuse('missing <ref> after --head');
  }
  return { base, head, json };
}

export function runCli(argv: readonly string[]): number {
  const parsed = parseCliArgs(argv);
  if ('exit' in parsed) {
    return parsed.exit;
  }
  const { base, head, json } = parsed;
  if (rejectOptionLikeRef(base) || rejectOptionLikeRef(head)) {
    console.error('refusing option-like git ref');
    return 2;
  }
  const result = reviewMigrationChange({ base, head });
  printReviewResult(result, { json });
  return result.exitCode;
}

if (import.meta.main) {
  process.exit(runCli(process.argv.slice(2)));
}
