import { randomBytes } from 'node:crypto';
import { createMigrationService } from '../migrations/migration.module.js';
import { MigrationHistoryClient } from './migration-history.client.js';
import { TestDatabaseClient } from './test-database.client.js';
import type { TestDatabase } from './test-database.client.js';
import { TestServerClient } from './test-server.client.js';
import { TestServerRepository } from './test-server.repository.js';
import {
  readHistoryFolder,
  readServerUrl,
  toLoginUrls,
} from './test-server.rules.js';

/** A private, migrated database on the server of `scripts/test-services.sh`; `close` drops it. */
export async function createTestDatabase({
  upTo,
}: {
  /** The tag of the last migration it holds; the whole history when left out. */
  readonly upTo?: string;
} = {}): Promise<TestDatabase> {
  // eslint-disable-next-line no-restricted-properties -- a test asks for a database without configuring one (DB-54, DB-75)
  const env = process.env;
  const serverUrl = readServerUrl(env);
  const histories = new MigrationHistoryClient(readHistoryFolder(env));
  const name = `test_${randomBytes(6).toString('hex')}`;
  const database = new TestDatabaseClient(
    name,
    toLoginUrls(serverUrl, name),
    new TestServerClient(
      serverUrl,
      new TestServerRepository(),
      histories,
      createMigrationService(),
    ),
  );
  await database.open(upTo);
  return database;
}
