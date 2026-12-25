import { randomBytes } from 'node:crypto';
import { findPackageJSON } from 'node:module';
import { dirname, join } from 'node:path';
import { createMigrationService } from '../migrations/migration.module.js';
import { MigrationHistoryClient } from './migration-history.client.js';
import { TestDatabaseClient } from './test-database.client.js';
import type { TestDatabase } from './test-database.client.js';
import { TestServerClient } from './test-server.client.js';
import { TestServerRepository } from './test-server.repository.js';
import { readServerUrl, toLoginUrls } from './test-server.rules.js';

// Found from the package, since Vitest runs this file from src/ and a consumer from dist/.
const PACKAGE = findPackageJSON(import.meta.url) ?? '';
const HISTORY = join(dirname(PACKAGE), 'migrations');

/** A private, migrated database on the server of `scripts/test-services.sh`; `close` drops it. */
export async function createTestDatabase({
  upTo,
}: {
  /** The tag of the last migration it holds; the whole history when left out. */
  readonly upTo?: string;
} = {}): Promise<TestDatabase> {
  // eslint-disable-next-line no-restricted-properties -- a test asks for a database without configuring one (DB-54)
  const serverUrl = readServerUrl(process.env);
  const name = `test_${randomBytes(6).toString('hex')}`;
  const database = new TestDatabaseClient(
    name,
    toLoginUrls(serverUrl, name),
    new TestServerClient(
      serverUrl,
      new TestServerRepository(),
      new MigrationHistoryClient(HISTORY),
      createMigrationService(),
    ),
  );
  await database.open(upTo);
  return database;
}
