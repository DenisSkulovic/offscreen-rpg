const CHECKLIST_LABELS = {
  lockingTableRewrite: 'locking / table rewrite',
  existingData: 'existing data',
  compatibility: 'compatibility',
  recovery: 'recovery',
  transactionCompatibility: 'transaction compatibility',
  expectedVerification: 'expected verification',
};

/**
 * @param {import('./migration-hints.mjs').NewMigrationReview} migration
 */
function printNewMigration(migration) {
  console.log(
    `  + ${migration.tag} (idx ${migration.idx}) sha256 ${migration.sqlSha256.slice(0, 12)}…`,
  );
  if (migration.hintCategories.length === 0) {
    console.log('    lexical hints: none detected (not classified as safe)');
  } else {
    console.log(`    lexical hints: ${migration.hintCategories.join(', ')}`);
  }
  const checklist = Object.entries(migration.manualChecklist)
    .filter(([, value]) => value)
    .map(
      ([key]) =>
        CHECKLIST_LABELS[/** @type {keyof typeof CHECKLIST_LABELS} */ (key)] ??
        key,
    );
  console.log(`    manual checklist: ${checklist.join('; ')}`);
  console.log(`    note: ${migration.lexicalRiskNote}`);
}

/**
 * @param {any} result a result of `reviewMigrationChange`
 * @param {{ json?: boolean }} [options]
 */
export function printReviewResult(result, options = {}) {
  if (options.json) {
    console.log(JSON.stringify(result, null, 2));
    return;
  }
  if (result.unavailable) {
    console.error(`migration change review unavailable: ${result.unavailable}`);
    return;
  }
  console.log(
    `base ${result.baseSha?.slice(0, 12)} → head ${result.headSha?.slice(0, 12)}`,
  );
  console.log(
    `journal entries: ${result.priorEntryCount} prior, ${result.headEntryCount} at head (${result.newMigrations.length} new)`,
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
