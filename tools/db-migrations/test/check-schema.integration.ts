// The schema check with the real drizzle-kit on real copies of the migration history.
import assert from 'node:assert/strict';
import { cpSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { onTestFinished, test } from 'vitest';
import {
  migrationsDir,
  toolRoot,
  validateHistory,
} from '../scripts/check-history.mjs';
import {
  checkSchema,
  inventory,
  runKit,
  writeConfig,
} from '../scripts/check-schema.mjs';

function fixture() {
  const root = mkdtempSync(path.join(toolRoot, '.check-schema-test-'));
  onTestFinished(() => {
    rmSync(root, { recursive: true, force: true });
  });
  const folder = path.join(root, 'history');
  cpSync(migrationsDir, folder, {
    recursive: true,
    errorOnExist: true,
    force: false,
  });
  return { root, folder };
}

/** The number of migrations in a valid history. */
function countEntries(folder: string): number {
  const journal: unknown = validateHistory(folder).journal;
  assert.ok(typeof journal === 'object' && journal !== null);
  const entries: unknown = Reflect.get(journal, 'entries');
  assert.ok(Array.isArray(entries));
  return entries.length;
}

test('actual added table requires matching migration metadata; generated history then passes', async () => {
  const { root, folder } = fixture();
  const schema = path.join(root, 'specimen.ts');
  writeFileSync(
    schema,
    `export * from '../src/index.ts';\nimport { pgTable, integer } from 'drizzle-orm/pg-core';\nexport const rollingGuardSpecimen = pgTable('dbf_rolling_guard_specimen', { id: integer('id').primaryKey() });\n`,
  );
  const before = inventory(folder);
  await assert.rejects(
    checkSchema({ folder, schema }),
    /unchanged generation modified history/,
  );
  assert.deepEqual(inventory(folder), before);
  const config = path.join(root, 'drizzle.config.ts');
  writeConfig(config, folder, schema);
  const count = countEntries(folder);
  runKit('generate', config, ['--name=rolling_guard_specimen']);
  assert.equal(countEntries(folder), count + 1);
  await checkSchema({ folder, schema });
});
