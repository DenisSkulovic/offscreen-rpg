// The history guard on the repository's own migration history, edited in memory.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { test } from 'vitest';
import { editFiles } from '@offscreen/config/edited-files';
import { migrationsDir, validateHistory } from './check-history.mjs';
import { checkSchema } from './check-schema.mjs';

/** The content of each file changed for a case; `null` is a file that is not there. */
type Edits = Readonly<Record<string, string | null>>;

function read(name: string): object {
  const value: unknown = JSON.parse(
    readFileSync(path.join(migrationsDir, name), 'utf8'),
  );
  assert.ok(typeof value === 'object' && value !== null);
  return value;
}
const terminal = `meta/${validateHistory(migrationsDir).terminalName}`;
const terminalWith = (change: object): Edits => ({
  [terminal]: JSON.stringify({ ...read(terminal), ...change }),
});

function journalOutOfOrder(): Edits {
  const journal = read('meta/_journal.json');
  const entries: unknown = Reflect.get(journal, 'entries');
  assert.ok(Array.isArray(entries));
  const last: unknown = entries.at(-1);
  assert.ok(typeof last === 'object' && last !== null);
  Reflect.set(last, 'idx', 99);
  return { 'meta/_journal.json': JSON.stringify(journal) };
}

const DAMAGED: readonly (readonly [string, Edits, RegExp])[] = [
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
];

test.each(DAMAGED)('history guard refuses %s', (_, edits, reason) => {
  editFiles(migrationsDir, edits);
  assert.throws(() => validateHistory(migrationsDir), reason);
});

test('missing terminal refuses before running Kit', async () => {
  editFiles(migrationsDir, { [terminal]: null });
  await assert.rejects(
    checkSchema({
      folder: migrationsDir,
      kit: () => assert.fail('Kit does not run'),
    }),
    /terminal snapshot/,
  );
});
