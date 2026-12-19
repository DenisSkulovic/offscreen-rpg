#!/usr/bin/env node
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  checkDiffedSql,
  checkPriorEntries,
  checkPriorSql,
  reviewAppendedEntries,
} from './history-checks.mjs';
import {
  JOURNAL_GIT_PATH,
  MIGRATIONS_GIT_PREFIX,
  defaultRunGit,
  gitShowBytes,
  parseJournal,
  rejectOptionLikeRef,
  resolveCommit,
  snapshotGitPath,
} from './git-history.mjs';
import { LEXICAL_HEURISTIC_NOTICE } from './migration-hints.mjs';
import { printReviewResult } from './review-output.mjs';

/** @typedef {import('./git-history.mjs').JournalEntry} JournalEntry */
/** @typedef {import('./git-history.mjs').GitResult} GitResult */

/**
 * @param {string} base
 * @param {string} head
 * @param {string} reason
 */
function unavailableResult(base, head, reason) {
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
function resolveRange(base, head, runGit) {
  const baseResolved = resolveCommit(base, runGit);
  if (!baseResolved.ok) return baseResolved;
  const headResolved = resolveCommit(head, runGit);
  if (!headResolved.ok) return headResolved;
  const baseSha = baseResolved.sha;
  const headSha = headResolved.sha;
  const ancestor = runGit(['merge-base', '--is-ancestor', baseSha, headSha]);
  if (!ancestor.ok || ancestor.status !== 0) {
    return {
      ok: false,
      reason: `base ${base} is not an ancestor of head ${head}`,
    };
  }
  return { ok: true, baseSha, headSha };
}

function readJournalEntries(baseSha, headSha, runGit) {
  const baseShow = gitShowBytes(baseSha, JOURNAL_GIT_PATH, runGit);
  if (!baseShow.ok) return baseShow;
  const headShow = gitShowBytes(headSha, JOURNAL_GIT_PATH, runGit);
  if (!headShow.ok) return headShow;
  try {
    return {
      ok: true,
      baseEntries: parseJournal(baseShow.bytes.toString('utf8')).entries,
      headEntries: parseJournal(headShow.bytes.toString('utf8')).entries,
    };
  } catch (error) {
    return {
      ok: false,
      reason: error instanceof Error ? error.message : String(error),
    };
  }
}

function terminalSnapshotWarnings(headEntries, { headSha, runGit }) {
  const finalEntry = headEntries.at(-1);
  if (!finalEntry) return [];
  const snapshotPath = snapshotGitPath(finalEntry.idx);
  if (gitShowBytes(headSha, snapshotPath, runGit).ok) return [];
  return [
    `missing terminal snapshot ${snapshotPath} for journal idx ${finalEntry.idx} (metadata reconciliation is DBOPS01; not repaired here)`,
  ];
}

/**
 * @param {object} input
 * @param {string} input.base
 * @param {string} [input.head]
 * @param {(args: string[]) => GitResult} [input.runGit]
 */
export function reviewMigrationChange({
  base,
  head = 'HEAD',
  runGit = defaultRunGit(),
}) {
  const range = resolveRange(base, head, runGit);
  if (!range.ok) return unavailableResult(base, head, range.reason);
  const { baseSha, headSha } = range;
  const git = { baseSha, headSha, runGit };

  const journals = readJournalEntries(baseSha, headSha, runGit);
  if (!journals.ok) return unavailableResult(base, head, journals.reason);
  const { baseEntries, headEntries } = journals;

  const appended = reviewAppendedEntries(baseEntries, headEntries, git);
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
    ...checkPriorSql(baseEntries, git),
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
    warnings: terminalSnapshotWarnings(headEntries, git),
    priorEntryCount: baseEntries.length,
    headEntryCount: headEntries.length,
    newMigrations: appended.newMigrations,
    lexicalHeuristicNotice: LEXICAL_HEURISTIC_NOTICE,
    exitCode: historyOk ? 0 : 1,
  };
}

const USAGE = 'usage: review-change.mjs --base <ref> [--head <ref>] [--json]';

/**
 * @param {string[]} argv
 * @returns {{ base?: string, head: string, json: boolean } | { exit: number }}
 */
function parseCliArgs(argv) {
  const parsed = { base: undefined, head: 'HEAD', json: false };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--json') {
      parsed.json = true;
    } else if (arg === '--base') {
      parsed.base = argv[++i];
    } else if (arg === '--head') {
      parsed.head = argv[++i];
    } else if (arg === '--help' || arg === '-h') {
      console.log(USAGE);
      return { exit: 0 };
    } else if (arg !== '--') {
      console.error(`unknown argument: ${arg}`);
      return { exit: 2 };
    }
  }
  return parsed;
}

/**
 * @param {string[]} argv
 */
export function runCli(argv) {
  const parsed = parseCliArgs(argv);
  if ('exit' in parsed) return parsed.exit;
  const { base, head, json } = parsed;
  if (!base) {
    console.error('missing required --base <ref>');
    return 2;
  }
  if (rejectOptionLikeRef(base) || rejectOptionLikeRef(head)) {
    console.error('refusing option-like git ref');
    return 2;
  }
  const result = reviewMigrationChange({ base, head });
  printReviewResult(result, { json });
  return result.exitCode ?? (result.historyOk ? 0 : 1);
}

const isMain =
  process.argv[1] &&
  path.resolve(process.argv[1]) ===
    path.resolve(fileURLToPath(import.meta.url));

if (isMain) {
  process.exit(runCli(process.argv.slice(2)));
}
