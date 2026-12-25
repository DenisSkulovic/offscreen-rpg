#!/usr/bin/env node
import { deepStrictEqual } from 'node:assert/strict';
import { lstatSync, readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';

import { readMigrationFiles } from 'drizzle-orm/migrator';
import { z } from 'zod';

import { journalEntrySchema, type JournalEntry } from './git-history.ts';

export const toolRoot = path.resolve(import.meta.dirname, '..');
export const migrationsDir = path.resolve(
  toolRoot,
  '../../packages/foundation/db/migrations',
);

const ROOT_ID = '00000000-0000-0000-0000-000000000000';
const headerSchema = z.object({
  version: z.literal('7'),
  dialect: z.literal('postgresql'),
});
const entriesSchema = z.object({ entries: z.array(z.unknown()).min(1) });
const sectionSchema = z.record(z.string(), z.unknown());
const SECTIONS = [
  'tables',
  'enums',
  'schemas',
  'sequences',
  'roles',
  'policies',
  'views',
  '_meta',
];
/** Loose: the digest of a snapshot covers every field it has. */
const snapshotSchema = z
  .looseObject({
    version: z.literal('7'),
    dialect: z.literal('postgresql'),
    id: z
      .string()
      .regex(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/),
    prevId: z.string(),
    tables: sectionSchema,
  })
  .refine((snapshot) =>
    SECTIONS.every((name) => sectionSchema.safeParse(snapshot[name]).success),
  );
type Snapshot = z.infer<typeof snapshotSchema>;

interface SnapshotFile {
  readonly idx: number;
  readonly name: string;
}

/** How the check reads the text of a file and the names in a folder. */
interface HistoryFiles {
  readonly read: (file: string) => string;
  readonly list: (folder: string) => string[];
}
const DISK: HistoryFiles = {
  read: (file) => readFileSync(file, 'utf8'),
  list: (folder) => readdirSync(folder),
};

function requireFact(ok: boolean, reason: string): asserts ok {
  if (!ok) {
    throw new Error(`migration metadata invalid: ${reason}`);
  }
}

function requireShape<T>(
  schema: z.ZodType<T>,
  value: unknown,
  reason: string,
): T {
  const parsed = schema.safeParse(value);
  requireFact(parsed.success, reason);
  return parsed.data;
}

function readJson(files: HistoryFiles, file: string): unknown {
  requireFact(
    lstatSync(file).isFile(),
    `not a regular file: ${path.basename(file)}`,
  );
  return JSON.parse(files.read(file));
}

function readJournalEntries(files: HistoryFiles, meta: string): JournalEntry[] {
  const journal = readJson(files, path.join(meta, '_journal.json'));
  requireShape(headerSchema, journal, 'journal header');
  const { entries } = requireShape(entriesSchema, journal, 'journal entries');
  const tags = new Set<string>();
  let when = 0;
  return entries.map((value, idx) => {
    const reason = `journal entry ${String(idx)}`;
    const entry = requireShape(journalEntrySchema, value, reason);
    requireFact(
      entry.idx === idx &&
        entry.version === '7' &&
        Number.isSafeInteger(entry.when) &&
        entry.when > when &&
        entry.tag.startsWith(`${String(idx).padStart(4, '0')}_`) &&
        /^\d{4,}_[A-Za-z0-9_-]+$/.test(entry.tag) &&
        !tags.has(entry.tag),
      reason,
    );
    tags.add(entry.tag);
    when = entry.when;
    return entry;
  });
}

function checkSqlInventory(
  files: HistoryFiles,
  folder: string,
  entries: readonly JournalEntry[],
): void {
  const sqlFiles = files.list(folder).filter((name) => name.endsWith('.sql'));
  deepStrictEqual(
    sqlFiles.sort(),
    entries.map(({ tag }) => `${tag}.sql`).sort(),
    'journal/SQL inventory mismatch',
  );
  for (const name of sqlFiles) {
    requireFact(
      lstatSync(path.join(folder, name)).isFile(),
      `nonregular SQL ${name}`,
    );
  }
}

function checkLoadedMigrations(
  folder: string,
  entries: readonly JournalEntry[],
): void {
  const loaded = readMigrationFiles({ migrationsFolder: folder });
  requireFact(loaded.length === entries.length, 'loaded SQL count');
  for (const [idx, migration] of loaded.entries()) {
    const entry = entries[idx];
    requireFact(
      migration.folderMillis === entry?.when &&
        migration.bps === entry.breakpoints &&
        /^[0-9a-f]{64}$/.test(migration.hash) &&
        Array.isArray(migration.sql),
      `loaded SQL entry ${String(idx)}`,
    );
  }
}

function listSnapshots(
  files: HistoryFiles,
  meta: string,
  entryCount: number,
): SnapshotFile[] {
  const snapshots = files
    .list(meta)
    .filter((name) => name.endsWith('_snapshot.json'))
    .map((name) => {
      const digits = /^(\d{4,})_snapshot\.json$/.exec(name)?.[1];
      requireFact(digits !== undefined, `snapshot filename ${name}`);
      const idx = Number(digits);
      requireFact(
        Number.isSafeInteger(idx) &&
          digits === String(idx).padStart(4, '0') &&
          idx < entryCount,
        `orphan snapshot ${name}`,
      );
      return { idx, name };
    })
    .sort((a, b) => a.idx - b.idx);
  const finalIdx = entryCount - 1;
  requireFact(
    snapshots[0]?.idx === 0 && snapshots.at(-1)?.idx === finalIdx,
    `missing root or terminal snapshot ${String(finalIdx)}`,
  );
  return snapshots;
}

/** Follows the snapshots from the root, and returns the last one. */
function checkSnapshotLineage(
  files: HistoryFiles,
  meta: string,
  snapshots: readonly SnapshotFile[],
): { terminal: Snapshot; terminalName: string } {
  const ids = new Set([ROOT_ID]);
  let parent = ROOT_ID;
  let last: { terminal: Snapshot; terminalName: string } | undefined;
  for (const { name } of snapshots) {
    const reason = `snapshot shape or lineage ${name}`;
    const snapshot = requireShape(
      snapshotSchema,
      readJson(files, path.join(meta, name)),
      reason,
    );
    requireFact(!ids.has(snapshot.id) && snapshot.prevId === parent, reason);
    ids.add(snapshot.id);
    parent = snapshot.id;
    last = { terminal: snapshot, terminalName: name };
  }
  requireFact(last !== undefined, 'no snapshot');
  return last;
}

// Offline metadata/inventory guard. The runtime migration runner retains its
// own journal validation, applied-ledger checks and connection authority.
export function validateHistory(
  folder: string,
  files = DISK,
): {
  entries: JournalEntry[];
  terminal: Snapshot;
  terminalName: string;
} {
  const meta = path.join(folder, 'meta');
  requireFact(
    lstatSync(folder).isDirectory() && lstatSync(meta).isDirectory(),
    'directory identity',
  );
  const entries = readJournalEntries(files, meta);
  checkSqlInventory(files, folder, entries);
  checkLoadedMigrations(folder, entries);
  const snapshots = listSnapshots(files, meta, entries.length);
  return { entries, ...checkSnapshotLineage(files, meta, snapshots) };
}

if (import.meta.main) {
  try {
    const { terminalName, terminal } = validateHistory(migrationsDir);
    console.log(
      `migration journal and snapshot lineage valid: ${terminalName} (${String(Object.keys(terminal.tables).length)} tables)`,
    );
  } catch (error) {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  }
}
