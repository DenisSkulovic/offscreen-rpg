// The history guard on the repository's own migration history, read as if some files differed.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import type * as Fs from 'node:fs';
import path from 'node:path';
import { beforeEach, test, vi } from 'vitest';
import { migrationsDir, validateHistory } from './check-history.ts';
import { checkSchema } from './check-schema.ts';

/** The content of each file changed for a case; `null` is a file that is not there. */
type Edits = Readonly<Record<string, string | null>>;

const edited = vi.hoisted(() => new Map<string, string | null>());
vi.mock('node:fs', async (importOriginal) => {
  const fs = await importOriginal<typeof Fs>();
  return {
    ...fs,
    readFileSync: (file: string, encoding: BufferEncoding) =>
      edited.get(file) ?? fs.readFileSync(file, encoding),
    readdirSync: (folder: string) => [
      ...fs
        .readdirSync(folder)
        .filter((name) => !edited.has(path.join(folder, name))),
      ...[...edited]
        .filter(
          ([file, text]) => path.dirname(file) === folder && text !== null,
        )
        .map(([file]) => path.basename(file)),
    ],
  };
});
beforeEach(() => {
  edited.clear();
});

function edit(edits: Edits): void {
  for (const [name, text] of Object.entries(edits)) {
    edited.set(path.join(migrationsDir, name), text);
  }
}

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
  edit(edits);
  assert.throws(() => validateHistory(migrationsDir), reason);
});

test('missing terminal refuses before running Kit', async () => {
  edit({ [terminal]: null });
  await assert.rejects(
    checkSchema({
      folder: migrationsDir,
      kit: () => assert.fail('Kit does not run'),
    }),
    /terminal snapshot/,
  );
});
