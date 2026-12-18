import { resolve } from 'node:path';
import { applyMigrations } from './migrate';
import { describeMigrationFailure } from './errors';

/** The explicit migrator target: nothing is inferred from runtime credentials or defaults. */
const VARIABLES = [
  'DATABASE_URL',
  'DB_MIGRATE_EXPECTED_DATABASE',
  'DB_MIGRATE_EXPECTED_ROLE',
] as const;

async function main(): Promise<void> {
  const {
    DATABASE_URL: connectionString,
    DB_MIGRATE_EXPECTED_DATABASE: expectedDatabase,
    DB_MIGRATE_EXPECTED_ROLE: expectedRole,
  } = process.env;
  if (!connectionString || !expectedDatabase || !expectedRole) {
    const missing = VARIABLES.filter((name) => !process.env[name]);
    console.error(`Migration not started: ${missing.join(', ')} not set.`);
    process.exitCode = 1;
    return;
  }
  try {
    await applyMigrations(
      { connectionString, expectedDatabase, expectedRole },
      resolve(__dirname, '../../../migrations'),
    );
    console.log('Database migrations applied.');
  } catch (error) {
    console.error(describeMigrationFailure(error));
    process.exitCode = 1;
  }
}

main().catch((error: unknown) => {
  console.error(describeMigrationFailure(error));
  process.exitCode = 1;
});
