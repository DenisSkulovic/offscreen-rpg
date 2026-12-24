import type { NewMigrationReview } from './migration-hints.ts';

interface ReviewHeader {
  readonly schema: 'offscreen.db-migration-review.v1';
  readonly baseRef: string;
  readonly headRef: string;
  readonly refusals: readonly string[];
  readonly warnings: readonly string[];
  readonly priorEntryCount: number;
  readonly headEntryCount: number;
  readonly newMigrations: readonly NewMigrationReview[];
  readonly lexicalHeuristicNotice: string;
}
interface CompletedReview extends ReviewHeader {
  readonly baseSha: string;
  readonly headSha: string;
  readonly historyOk: boolean;
  readonly exitCode: 0 | 1;
}
/** The two refs could not be compared, and `unavailable` says why. */
export interface UnavailableReview extends ReviewHeader {
  readonly baseSha: null;
  readonly headSha: null;
  readonly historyOk: false;
  readonly unavailable: string;
  readonly exitCode: 2;
}
export type MigrationReview = CompletedReview | UnavailableReview;

const CHECKLIST_LABELS = [
  ['lockingTableRewrite', 'locking / table rewrite'],
  ['existingData', 'existing data'],
  ['compatibility', 'compatibility'],
  ['recovery', 'recovery'],
  ['transactionCompatibility', 'transaction compatibility'],
  ['expectedVerification', 'expected verification'],
] as const;

function printNewMigration(migration: NewMigrationReview): void {
  console.log(
    `  + ${migration.tag} (idx ${String(migration.idx)}) sha256 ${migration.sqlSha256.slice(0, 12)}…`,
  );
  if (migration.hintCategories.length === 0) {
    console.log('    lexical hints: none detected (not classified as safe)');
  } else {
    console.log(`    lexical hints: ${migration.hintCategories.join(', ')}`);
  }
  const checklist = CHECKLIST_LABELS.filter(
    ([topic]) => migration.manualChecklist[topic],
  ).map(([, label]) => label);
  console.log(`    manual checklist: ${checklist.join('; ')}`);
  console.log(`    note: ${migration.lexicalRiskNote}`);
}

export function printReviewResult(
  result: MigrationReview,
  options: { readonly json?: boolean } = {},
): void {
  if (options.json) {
    console.log(JSON.stringify(result, null, 2));
    return;
  }
  if ('unavailable' in result) {
    console.error(`migration change review unavailable: ${result.unavailable}`);
    return;
  }
  console.log(
    `base ${result.baseSha.slice(0, 12)} → head ${result.headSha.slice(0, 12)}`,
  );
  console.log(
    `journal entries: ${String(result.priorEntryCount)} prior, ${String(result.headEntryCount)} at head (${String(result.newMigrations.length)} new)`,
  );
  console.log(result.lexicalHeuristicNotice);
  for (const migration of result.newMigrations) {
    printNewMigration(migration);
  }
  for (const warning of result.warnings) {
    console.error(`warning: ${warning}`);
  }
  for (const refusal of result.refusals) {
    console.error(`refusal: ${refusal}`);
  }
  if (result.historyOk) {
    console.log('migration history integrity: ok');
  } else {
    console.error('migration history integrity: refused');
  }
}
