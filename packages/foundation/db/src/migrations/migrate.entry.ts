import { describeMigrationFailure } from './migrate-command.rules.js';
import { createMigrationService } from './migration.module.js';

createMigrationService()
  .migrateFromEnvironment(process.env, process.argv[2])
  .then(
    ({ succeeded, line }) => {
      if (succeeded) {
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
