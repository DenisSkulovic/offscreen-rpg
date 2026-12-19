#!/usr/bin/env node
import { deepStrictEqual } from 'node:assert/strict';
import { lstatSync, readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { readMigrationFiles } from 'drizzle-orm/migrator';

export const toolRoot = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '..',
);
export const migrationsDir = path.resolve(
  toolRoot,
  '../../packages/foundation/db/migrations',
);
const rootId = '00000000-0000-0000-0000-000000000000';
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const record = (value) =>
  value !== null && typeof value === 'object' && !Array.isArray(value);
function requireFact(ok, reason) {
  if (!ok) throw new Error(`migration metadata invalid: ${reason}`);
}
function readJson(file) {
  requireFact(
    lstatSync(file).isFile(),
    `not a regular file: ${path.basename(file)}`,
  );
  return JSON.parse(readFileSync(file, 'utf8'));
}

const SNAPSHOT_SECTIONS = [
  'tables',
  'enums',
  'schemas',
  'sequences',
  'roles',
  'policies',
  'views',
  '_meta',
];

function readJournal(meta) {
  const journal = readJson(path.join(meta, '_journal.json'));
  requireFact(
    record(journal) &&
      journal.version === '7' &&
      journal.dialect === 'postgresql',
    'journal header',
  );
  requireFact(
    Array.isArray(journal.entries) && journal.entries.length > 0,
    'journal entries',
  );
  return journal;
}

function isValidEntry(entry, idx, when, tags) {
  const prefix = String(idx).padStart(4, '0') + '_';
  return (
    record(entry) &&
    entry.idx === idx &&
    entry.version === '7' &&
    Number.isSafeInteger(entry.when) &&
    entry.when > when &&
    typeof entry.tag === 'string' &&
    entry.tag.startsWith(prefix) &&
    /^\d{4,}_[A-Za-z0-9_-]+$/.test(entry.tag) &&
    typeof entry.breakpoints === 'boolean' &&
    !tags.has(entry.tag)
  );
}

function collectTags(journal) {
  const tags = new Set();
  let when = 0;
  for (const [idx, entry] of journal.entries.entries()) {
    requireFact(isValidEntry(entry, idx, when, tags), `journal entry ${idx}`);
    tags.add(entry.tag);
    when = entry.when;
  }
  return tags;
}

function checkSqlInventory(folder, tags) {
  const sqlFiles = readdirSync(folder).filter((name) => name.endsWith('.sql'));
  deepStrictEqual(
    sqlFiles.sort(),
    [...tags].map((tag) => `${tag}.sql`).sort(),
    'journal/SQL inventory mismatch',
  );
  for (const name of sqlFiles)
    requireFact(
      lstatSync(path.join(folder, name)).isFile(),
      `nonregular SQL ${name}`,
    );
}

function checkLoadedMigrations(folder, journal) {
  const loaded = readMigrationFiles({ migrationsFolder: folder });
  requireFact(loaded.length === journal.entries.length, 'loaded SQL count');
  for (const [idx, migration] of loaded.entries()) {
    const entry = journal.entries[idx];
    requireFact(
      migration.folderMillis === entry.when &&
        migration.bps === entry.breakpoints &&
        /^[0-9a-f]{64}$/.test(migration.hash) &&
        Array.isArray(migration.sql),
      `loaded SQL entry ${idx}`,
    );
  }
}

function listSnapshots(meta, journal) {
  const snapshots = readdirSync(meta)
    .filter((name) => name.endsWith('_snapshot.json'))
    .map((name) => {
      const match = /^(\d{4,})_snapshot\.json$/.exec(name);
      requireFact(match, `snapshot filename ${name}`);
      const idx = Number(match[1]);
      requireFact(
        Number.isSafeInteger(idx) &&
          match[1] === String(idx).padStart(4, '0') &&
          idx < journal.entries.length,
        `orphan snapshot ${name}`,
      );
      return { idx, name };
    })
    .sort((a, b) => a.idx - b.idx);
  const finalIdx = journal.entries.length - 1;
  requireFact(
    snapshots[0]?.idx === 0 && snapshots.at(-1)?.idx === finalIdx,
    `missing root or terminal snapshot ${finalIdx}`,
  );
  return snapshots;
}

function isValidSnapshot(snapshot, ids, parent) {
  return (
    record(snapshot) &&
    snapshot.version === '7' &&
    snapshot.dialect === 'postgresql' &&
    typeof snapshot.id === 'string' &&
    uuid.test(snapshot.id) &&
    !ids.has(snapshot.id) &&
    snapshot.prevId === parent &&
    SNAPSHOT_SECTIONS.every((key) => record(snapshot[key]))
  );
}

function checkSnapshotLineage(meta, snapshots) {
  const ids = new Set([rootId]);
  let parent = rootId;
  let terminal;
  for (const { name } of snapshots) {
    const snapshot = readJson(path.join(meta, name));
    requireFact(
      isValidSnapshot(snapshot, ids, parent),
      `snapshot shape or lineage ${name}`,
    );
    ids.add(snapshot.id);
    parent = snapshot.id;
    terminal = snapshot;
  }
  return terminal;
}

// Offline metadata/inventory guard. The runtime migration runner retains its
// own journal validation, applied-ledger checks and connection authority.
export function validateHistory(folder) {
  const meta = path.join(folder, 'meta');
  requireFact(
    lstatSync(folder).isDirectory() && lstatSync(meta).isDirectory(),
    'directory identity',
  );
  const journal = readJournal(meta);
  const tags = collectTags(journal);
  checkSqlInventory(folder, tags);
  checkLoadedMigrations(folder, journal);
  const snapshots = listSnapshots(meta, journal);
  const terminal = checkSnapshotLineage(meta, snapshots);
  return { journal, terminal, terminalName: snapshots.at(-1).name };
}

if (
  process.argv[1] &&
  pathToFileURL(path.resolve(process.argv[1])).href === import.meta.url
) {
  try {
    const { terminalName, terminal } = validateHistory(migrationsDir);
    console.log(
      `migration journal and snapshot lineage valid: ${terminalName} (${Object.keys(terminal.tables).length} tables)`,
    );
  } catch (error) {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  }
}
