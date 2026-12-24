import { MigrationService } from './migration.service.js';
import { MigratorClient } from './migrator.client.js';
import { TargetDatabaseRepository } from './target-database.repository.js';

export function createMigrationService(): MigrationService {
  return new MigrationService(
    new MigratorClient(),
    new TargetDatabaseRepository(),
  );
}
