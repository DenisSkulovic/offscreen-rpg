import { randomBytes } from 'node:crypto';
import { findPackageJSON } from 'node:module';
import { dirname, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { createMigrationService } from '../migrations/migration.module';
import { MigrationHistoryClient } from './migration-history.client';
import { TestDatabaseClient, type TestDatabase } from './test-database.client';
import { TestServerClient } from './test-server.client';
import { TestServerRepository } from './test-server.repository';
import { readServerUrl, toLoginUrls } from './test-server.rules';

// Found from the package, since Vitest runs this file from src/ and a consumer from dist/.
const PACKAGE = findPackageJSON(pathToFileURL(__filename)) ?? '';
const HISTORY = join(dirname(PACKAGE), 'migrations');

/** A private, migrated database on the server of `scripts/test-services.sh`; `close` drops it. */
export async function createTestDatabase({
  upTo,
}: {
  /** The tag of the last migration it holds; the whole history when left out. */
  readonly upTo?: string;
} = {}): Promise<TestDatabase> {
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
