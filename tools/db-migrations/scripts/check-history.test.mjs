// The history guard on the repository's own migration history, edited in memory.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { editFiles } from '@offscreen/config/edited-files';
import { migrationsDir, validateHistory } from './check-history.mjs';
import { checkSchema } from './check-schema.mjs';

const read = (name) =>
  JSON.parse(readFileSync(path.join(migrationsDir, name), 'utf8'));
const terminal = `meta/${validateHistory(migrationsDir).terminalName}`;
const terminalWith = (change) => ({
  [terminal]: JSON.stringify({ ...read(terminal), ...change }),
});

function journalOutOfOrder() {
  const journal = read('meta/_journal.json');
  journal.entries.at(-1).idx = 99;
  return { 'meta/_journal.json': JSON.stringify(journal) };
}

for (const [label, edits, reason] of [
  ['missing terminal', { [terminal]: null }, /terminal snapshot/],
  ['malformed terminal', { [terminal]: '{' }, /JSON/],
  [
    'wrong terminal parent',
    terminalWith({ prevId: '11111111-1111-1111-1111-111111111111' }),
    /snapshot shape or lineage/,
  ],
  [
    'duplicate snapshot ID',
    terminalWith({ id: '00000000-0000-0000-0000-000000000000' }),
    /snapshot shape or lineage/,
  ],
  [
    'orphan snapshot',
    { 'meta/999999_snapshot.json': JSON.stringify(read(terminal)) },
    /orphan snapshot/,
  ],
  [
    'orphan SQL',
    { '999999_guard_orphan.sql': 'SELECT 1;' },
    /inventory mismatch/,
  ],
  ['invalid journal order', journalOutOfOrder(), /journal entry/],
]) {
  test(`history guard refuses ${label}`, (t) => {
    editFiles(t, migrationsDir, edits);
    assert.throws(() => validateHistory(migrationsDir), reason);
  });
}

test('missing terminal refuses before running Kit', async (t) => {
  editFiles(t, migrationsDir, { [terminal]: null });
  await assert.rejects(
    checkSchema({
      folder: migrationsDir,
      kit: () => assert.fail('Kit does not run'),
    }),
    /terminal snapshot/,
  );
});
