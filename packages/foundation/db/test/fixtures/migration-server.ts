import { join, resolve } from 'node:path';

import { editFiles } from '@offscreen/config/edited-files';

import { readMigrationFiles } from 'drizzle-orm/migrator';

import type { ExpectedStatement } from '../../src/testing/index.js';
import { readJournal } from './journal.js';
import { must } from './must.js';

/** The one-entry history the runner's cases apply. */
export const FIXTURE = resolve(import.meta.dirname, 'migrations');

// Port 1 refuses connections at once: a run that tried to connect would fail with a
// connection error, not a refusal.
export const TARGET = {
  connectionString: 'postgresql://game_migrate:supersecret@127.0.0.1:1/game',
  expectedDatabase: 'game',
  expectedRole: 'game_migrate',
};

export const LEDGER = 'FROM drizzle.__drizzle_migrations';

export function answered(
  statement: string,
  ...rows: Readonly<Record<string, unknown>>[]
): ExpectedStatement {
  return { statement, answer: rows };
}

/** The ledger rows of a database that holds the fixture history. */
export function recorded() {
  return readMigrationFiles({ migrationsFolder: FIXTURE }).map((entry) => ({
    hash: entry.hash,
    created_at: String(entry.folderMillis),
  }));
}

export function identity(changed: object = {}): ExpectedStatement {
  return answered('session_user', {
    session_user: TARGET.expectedRole,
    current_user: TARGET.expectedRole,
    db: TARGET.expectedDatabase,
    recovery: false,
    ...changed,
  });
}

/** What a server answers when nothing is wrong, in the order the run asks. */
export const ACCEPTED = [
  answered('pg_has_role'),
  answered("set_config('search_path'"),
  answered('pg_try_advisory_lock', { acquired: true }),
  answered("set_config('lock_timeout'"),
  answered('nspowner'),
  answered('to_regclass', { ledger: 'drizzle.__drizzle_migrations' }),
];

/** What a run asks an empty database until it applies its first migration. */
export function emptyDatabase(): ExpectedStatement[] {
  return [
    identity(),
    ...ACCEPTED.slice(0, 5),
    { ...answered('to_regclass', { ledger: null }), times: 1 },
    answered('LIMIT 1'),
    answered('CREATE SCHEMA IF NOT EXISTS'),
    answered('CREATE TABLE IF NOT EXISTS'),
    answered('order by created_at desc limit 1'),
  ];
}

/** A database whose ledger already records the whole fixture history. */
export function currentDatabase(): ExpectedStatement[] {
  return [
    identity(),
    ...ACCEPTED,
    answered(LEDGER, ...recorded()),
    answered('CREATE SCHEMA IF NOT EXISTS'),
    answered('CREATE TABLE IF NOT EXISTS'),
    answered('order by created_at desc limit 1', {
      id: 1,
      ...must(recorded().at(-1)),
    }),
  ];
}

/** The fixture history with one more entry, whose timestamp is `when`. */
export function makeSecondEntry(when: number): void {
  const journal = readJournal(join(FIXTURE, 'meta/_journal.json'));
  journal.entries.push({
    idx: 1,
    version: '7',
    when,
    tag: '0001_second',
    breakpoints: true,
  });
  editFiles(FIXTURE, {
    'meta/_journal.json': JSON.stringify(journal),
    '0001_second.sql': 'SELECT 1;\n',
  });
}

/** The steps of `order` that the texts hold, each after the one before it. */
export function makeStepsReached(
  texts: readonly string[],
  order: readonly string[],
): string[] {
  let at = -1;
  return order.filter((step) => {
    const found = texts.findIndex((text, i) => i > at && text.includes(step));
    at = found === -1 ? at : found;
    return found !== -1;
  });
}
