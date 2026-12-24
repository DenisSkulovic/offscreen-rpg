import { randomBytes } from 'node:crypto';
import { resolve } from 'node:path';
import { createMigrationService } from '../migrations/migration.module';
import { MigrationHistoryClient } from './migration-history.client';
import { TestDatabaseClient, type TestDatabase } from './test-database.client';
import { TestServerClient } from './test-server.client';
import { TestServerRepository } from './test-server.repository';
import { readServerUrl, toLoginUrls } from './test-server.rules';

const HISTORY = resolve(__dirname, '../../../migrations');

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
