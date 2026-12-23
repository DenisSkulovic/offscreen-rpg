import { MigrationService } from './migration.service';
import { MigratorClient } from './migrator.client';
import { TargetDatabaseRepository } from './target-database.repository';

export function createMigrationService(): MigrationService {
  return new MigrationService(
    new MigratorClient(),
    new TargetDatabaseRepository(),
  );
}
