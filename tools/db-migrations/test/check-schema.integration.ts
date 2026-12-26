// The schema check with the real drizzle-kit, which a stub cannot stand in for: whether it finds
// a difference between the declared tables and the migration history.
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { onTestFinished, test } from 'vitest';
import { migrationsDir, toolRoot } from '../scripts/check-history.ts';
import { checkSchema, inventory } from '../scripts/check-schema.ts';

test('MIG-8 MIG-22 the declared tables are the ones the migration history leaves', async () => {
  await checkSchema();
});

test('MIG-8 MIG-19 a table without a migration is refused, and the history stays as it was', async () => {
  const root = mkdtempSync(path.join(toolRoot, '.check-schema-test-'));
  onTestFinished(() => {
    rmSync(root, { recursive: true, force: true });
  });
  const schema = path.join(root, 'specimen.ts');
  writeFileSync(
    schema,
    `export * from '../src/index.ts';\nimport { pgTable, integer } from 'drizzle-orm/pg-core';\nexport const specimen = pgTable('specimen', { id: integer('id').primaryKey() });\n`,
  );
  const before = inventory(migrationsDir);
  await assert.rejects(
    checkSchema({ schema }),
    /unchanged generation modified history/,
  );
  assert.deepEqual(inventory(migrationsDir), before);
});
