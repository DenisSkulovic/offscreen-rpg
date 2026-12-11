import assert from 'node:assert/strict';
import {
  cpSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
  unlinkSync,
} from 'node:fs';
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
const read = (file) => JSON.parse(readFileSync(file, 'utf8'));
const write = (file, value) =>
  writeFileSync(file, JSON.stringify(value, null, 2));

for (const [label, change] of [
  ['missing terminal', (folder, terminal) => unlinkSync(terminal)],
  ['malformed terminal', (folder, terminal) => writeFileSync(terminal, '{')],
  [
    'wrong terminal parent',
    (folder, terminal) =>
      write(terminal, {
        ...read(terminal),
        prevId: '11111111-1111-1111-1111-111111111111',
      }),
  ],
  [
    'duplicate snapshot ID',
    (folder, terminal) =>
      write(terminal, {
        ...read(terminal),
        id: '00000000-0000-0000-0000-000000000000',
      }),
  ],
  [
    'orphan snapshot',
    (folder, terminal) =>
      write(path.join(folder, 'meta/999999_snapshot.json'), read(terminal)),
  ],
  [
    'orphan SQL',
    (folder) =>
      writeFileSync(path.join(folder, '999999_guard_orphan.sql'), 'SELECT 1;'),
  ],
  [
    'invalid journal order',
    (folder) => {
      const file = path.join(folder, 'meta/_journal.json');
      const journal = read(file);
      journal.entries.at(-1).idx = 99;
      write(file, journal);
    },
  ],
]) {
  test(`history guard refuses ${label}`, (t) => {
    const { folder } = fixture(t);
    const { terminalName } = validateHistory(folder);
    change(folder, path.join(folder, 'meta', terminalName));
    assert.throws(() => validateHistory(folder));
  });
}

test('unchanged actual registry passes, foreign scratch and original bytes survive', async (t) => {
  const { root, folder } = fixture(t);
  const foreign = path.join(root, 'foreign.txt');
  writeFileSync(foreign, 'foreign custody');
  const before = inventory(folder);
  await checkSchema({ folder });
  assert.deepEqual(inventory(folder), before);
  assert.equal(readFileSync(foreign, 'utf8'), 'foreign custody');
});

test('successful generator producing unexpected files is refused', async (t) => {
  const { folder } = fixture(t);
  const before = inventory(folder);
  const kit = (command, config) => {
    if (command === 'generate')
      writeFileSync(
        path.join(path.dirname(config), 'history', 'unexpected.txt'),
        'unexpected',
      );
  };
  await assert.rejects(
    checkSchema({ folder, kit }),
    /unchanged generation modified history/,
  );
  assert.deepEqual(inventory(folder), before);
});

test('missing terminal refuses before running Kit', async (t) => {
  const { folder } = fixture(t);
  const { terminalName } = validateHistory(folder);
  unlinkSync(path.join(folder, 'meta', terminalName));
  const before = inventory(folder);
  let called = false;
  await assert.rejects(
    checkSchema({
      folder,
      kit: () => {
        called = true;
      },
    }),
    /terminal snapshot/,
  );
  assert.equal(called, false);
  assert.deepEqual(inventory(folder), before);
});

test('actual added table requires matching migration metadata; generated history then passes', async (t) => {
  const { root, folder } = fixture(t);
  const schema = path.join(root, 'specimen.ts');
  writeFileSync(
    schema,
    `export * from '../src/registry/index.ts';\nimport { pgTable, integer } from 'drizzle-orm/pg-core';\nexport const rollingGuardSpecimen = pgTable('dbf_rolling_guard_specimen', { id: integer('id').primaryKey() });\n`,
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
