import { resolve } from 'node:path';
import { applyMigrations } from './migrate';
import { runMigrateCommand } from './command';
import { describeMigrationFailure } from './errors';

runMigrateCommand(process.env, (target) =>
  applyMigrations(target, resolve(__dirname, '../../../migrations')),
).then(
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
