import type { Client } from 'pg';

import { MigrationService } from '../../src/migrations/migration.service.js';
import { MigratorClient } from '../../src/migrations/migrator.client.js';
import { TargetDatabaseRepository } from '../../src/migrations/target-database.repository.js';
import { scriptedDatabase } from '../../src/testing/index.js';
import type { ExpectedStatement } from '../../src/testing/index.js';
import { spyOnConnect, spyOnEnd, spyOnQuery } from './pg-calls.js';

/**
 * The migration service over a server that answers only `expected`. `connected` is each client
 * that connected; `reach` rejects a connection instead.
 */
export async function setupMigrationService(
  expected: readonly ExpectedStatement[] = [],
  reach = () => Promise.resolve(),
  migrator = new MigratorClient(),
) {
  const { db, statements } = scriptedDatabase(expected);
  const server = await db.$client.connect();
  const connected: Client[] = [];
  const connect = spyOnConnect(function (this: Client) {
    connected.push(this);
    return reach();
  });
  spyOnQuery(server.query.bind(server));
  return {
    MigrationService: new MigrationService(
      migrator,
      new TargetDatabaseRepository(),
    ),
    statements,
    connect,
    connected,
    end: spyOnEnd(),
  };
}
