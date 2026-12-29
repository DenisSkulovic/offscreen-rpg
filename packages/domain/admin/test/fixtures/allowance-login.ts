// The `game_admin_allowance` login on a test database, with exactly the local grant file's rights
// there. The role belongs to the server like the other two: made when missing, never dropped, and
// without the local setup's connection limit, because test files run side by side.
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  createDatabase,
  readDatabaseConfig,
  type Database,
} from '@offscreen/db';
import type { TestDatabase } from '@offscreen/db/test-database';

const PASSWORD = 'disposable';

// test/fixtures -> the repository root.
export const GRANTS = readFileSync(
  resolve(
    dirname(fileURLToPath(import.meta.url)),
    '../../../../../infra/development/admin-allowance-grants.sql',
  ),
  'utf8',
);

/** A pool of `role`, whose password is the disposable one. */
export function openAs(
  database: TestDatabase,
  role: string,
  settings: Record<string, string> = {},
): Database {
  const url = new URL(database.urls.admin);
  url.username = role;
  url.password = PASSWORD;
  return createDatabase(
    readDatabaseConfig({ DATABASE_URL: url.href, ...settings }),
    () => undefined,
  );
}

/** Close it before the database. */
export async function openAllowanceLogin(
  database: TestDatabase,
): Promise<Database> {
  // Two files may find it missing at once.
  await database.admin.query(`
    do $$ begin
      create role game_admin_allowance login noinherit nosuperuser nocreatedb nocreaterole
        password '${PASSWORD}';
    exception when duplicate_object or unique_violation then null; end $$`);
  // The grant file names the local database; here it is this test database.
  await database.admin.query(
    GRANTS.replace(
      'ON DATABASE game ',
      `ON DATABASE ${new URL(database.urls.admin).pathname.slice(1)} `,
    ),
  );
  return openAs(database, 'game_admin_allowance');
}
