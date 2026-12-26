// The history guard on the repository's own migration history, read as if some files differed.
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { test } from 'vitest';
import { migrationsDir, toolRoot, validateHistory } from './check-history.ts';
import { checkSchema, inventory } from './check-schema.ts';

/** The content of each file that differs in a case or is there beside the real ones; `null` for one that is not there. */
type Edits = Readonly<Record<string, string | null>>;

/** A history of the tool's test fixtures: a journal and its SQL, without any snapshot. */
const NO_SNAPSHOT = path.join(
  toolRoot,
  'test/fixtures/history-without-snapshot',
);

/** The repository's history as if the named files held other text, or were missing. */
const filesWith = (edits: Edits) => ({
  read: (file: string) =>
    edits[path.relative(migrationsDir, file)] ?? readFileSync(file, 'utf8'),
  list: (folder: string) => {
    const names = new Set(readdirSync(folder));
    for (const [name, text] of Object.entries(edits)) {
      const file = path.join(migrationsDir, name);
      if (path.dirname(file) !== folder) {
        continue;
      }
      if (text === null) {
        names.delete(path.basename(file));
      } else {
        names.add(path.basename(file));
      }
    }
    return [...names];
  },
});

function read(name: string): object {
  const value: unknown = JSON.parse(
    readFileSync(path.join(migrationsDir, name), 'utf8'),
  );
  assert.ok(typeof value === 'object' && value !== null);
  return value;
}
const { entries, terminalName } = validateHistory(migrationsDir);
const terminal = `meta/${terminalName}`;
const snapshot = (idx: number) =>
  `meta/${String(idx).padStart(4, '0')}_snapshot.json`;
const terminalWith = (change: object): Edits => ({
  [terminal]: JSON.stringify({ ...read(terminal), ...change }),
});
/** The journal with a change in its last entry. */
const lastEntryWith = (change: object): Edits => ({
  'meta/_journal.json': JSON.stringify({
    ...read('meta/_journal.json'),
    entries: entries.map((entry, idx) =>
      idx === entries.length - 1 ? { ...entry, ...change } : entry,
    ),
  }),
});

const refuses = (edits: Edits, reason: RegExp) => {
  assert.throws(() => validateHistory(migrationsDir, filesWith(edits)), reason);
};

test.each<[string, Edits]>([
  ['a number out of order', lastEntryWith({ idx: 99 })],
  ['a time that is not later', lastEntryWith({ when: entries[0]?.when })],
  ['a malformed entry', lastEntryWith({ breakpoints: 'yes' })],
])('MIG-5 the history check refuses %s', (_, edits) => {
  refuses(edits, /journal entry/);
});

test.each<[string, Edits]>([
  ['SQL without an entry', { '999999_guard_orphan.sql': 'SELECT 1;' }],
  ['an entry without SQL', { [`${String(entries[1]?.tag)}.sql`]: null }],
])('MIG-6 the history check refuses %s', (_, edits) => {
  refuses(edits, /inventory mismatch/);
});

test.each<[string, Edits, RegExp]>([
  ['a snapshot that is no JSON', { [terminal]: '{' }, /JSON/],
  [
    'a malformed snapshot',
    terminalWith({ tables: [] }),
    /snapshot shape or lineage/,
  ],
  [
    'a snapshot with another predecessor',
    terminalWith({ prevId: '11111111-1111-1111-1111-111111111111' }),
    /snapshot shape or lineage/,
  ],
  [
    'two snapshots with one identity',
    terminalWith({ id: '00000000-0000-0000-0000-000000000000' }),
    /snapshot shape or lineage/,
  ],
  [
    'a snapshot of no migration',
    { 'meta/999999_snapshot.json': '{}' },
    /orphan snapshot/,
  ],
  ['a missing first snapshot', { [snapshot(0)]: null }, /missing root/],
  ['a missing last snapshot', { [terminal]: null }, /missing root/],
])('MIG-7 the history check refuses %s', (_, edits, reason) => {
  refuses(edits, reason);
});

test('MIG-23 the history check accepts a missing snapshot in the middle that the next one skips', () => {
  const last = entries.length - 1;
  const before: unknown = Reflect.get(read(snapshot(last - 2)), 'id');
  const edits = {
    ...terminalWith({ prevId: before }),
    [snapshot(last - 1)]: null,
  };
  assert.equal(
    validateHistory(migrationsDir, filesWith(edits)).terminalName,
    terminalName,
  );
});

test('MIG-19 the history check leaves the history as it was, accepted or refused', () => {
  const accepted = inventory(migrationsDir);
  const refused = inventory(NO_SNAPSHOT);
  validateHistory(migrationsDir);
  assert.throws(() => validateHistory(NO_SNAPSHOT), /terminal snapshot/);
  assert.deepEqual(inventory(migrationsDir), accepted);
  assert.deepEqual(inventory(NO_SNAPSHOT), refused);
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
