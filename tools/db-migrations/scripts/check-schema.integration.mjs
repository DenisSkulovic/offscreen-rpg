// The schema check with the real drizzle-kit on real copies of the migration history.
import assert from 'node:assert/strict';
import { cpSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { migrationsDir, toolRoot, validateHistory } from './check-history.mjs';
import {
  checkSchema,
  inventory,
  runKit,
  writeConfig,
} from './check-schema.mjs';

function fixture(t) {
  const root = mkdtempSync(path.join(toolRoot, '.check-schema-test-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const folder = path.join(root, 'history');
  cpSync(migrationsDir, folder, {
    recursive: true,
    errorOnExist: true,
    force: false,
  });
  return { root, folder };
}

test('actual added table requires matching migration metadata; generated history then passes', async (t) => {
  const { root, folder } = fixture(t);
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
  const count = validateHistory(folder).journal.entries.length;
  runKit('generate', config, ['--name=rolling_guard_specimen']);
  assert.equal(validateHistory(folder).journal.entries.length, count + 1);
  await checkSchema({ folder, schema });
});
