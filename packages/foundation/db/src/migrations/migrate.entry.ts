import { resolve } from 'node:path';
import { describeMigrationFailure } from './migrate-command.rules';
import { createMigrationService } from './migration.module';

createMigrationService()
  .migrateFromEnvironment(
    process.env,
    resolve(__dirname, '../../../migrations'),
  )
  .then(
    ({ applied, line }) => {
      if (applied) {
        console.log(line);
        return;
      }
      console.error(line);
      process.exitCode = 1;
    },
    (error: unknown) => {
      console.error(describeMigrationFailure(error));
      process.exitCode = 1;
    },
  );
