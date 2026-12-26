// The history guard on the repository's own migration history, read as if some files differed.
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { test } from 'vitest';
import { migrationsDir, validateHistory } from './check-history.ts';
import { checkSchema } from './check-schema.ts';

/** The content of each file that differs in a case, or is there beside the real ones. */
type Edits = Readonly<Record<string, string>>;

/** The history in db's own test fixtures: a journal and its SQL, without any snapshot. */
const NO_SNAPSHOT = path.join(migrationsDir, '../test/fixtures/migrations');

/** The repository's history as if the named files held other text. */
const filesWith = (edits: Edits) => ({
  read: (file: string) =>
    edits[path.relative(migrationsDir, file)] ?? readFileSync(file, 'utf8'),
  list: (folder: string) => {
    const edited = Object.keys(edits).map((name) =>
      path.join(migrationsDir, name),
    );
    const inside = edited.filter((file) => path.dirname(file) === folder);
    return [
      ...new Set([
        ...readdirSync(folder),
        ...inside.map((file) => path.basename(file)),
      ]),
    ];
  },
});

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

test.each(DAMAGED)(
  'MIG-5 MIG-6 MIG-7 the history check refuses %s',
  (_, edits, reason) => {
    assert.throws(
      () => validateHistory(migrationsDir, filesWith(edits)),
      reason,
    );
  },
);

test('MIG-7 the history check refuses a history without its last snapshot', () => {
  assert.throws(() => validateHistory(NO_SNAPSHOT), /terminal snapshot/);
});

test('MIG-7 the schema check refuses a history without its last snapshot before the generator runs', async () => {
  await assert.rejects(
    checkSchema({
      folder: NO_SNAPSHOT,
      kit: () => assert.fail('Kit does not run'),
    }),
    /terminal snapshot/,
  );
});
