import { resolve } from 'node:path';
import { applyMigrations } from './migrate';
import { formatMigrationFailure } from './diagnostics';

/** Explicit migrator target: nothing is inferred from runtime credentials or defaults. */
function requiredEnv(name: string): string {
  const value = process.env[name];
  if (!value) {
    throw new Error(`${name} is required`);
  }
  return value;
}

async function main(): Promise<void> {
  try {
    await applyMigrations(
      {
        connectionString: requiredEnv('DATABASE_URL'),
        expectedDatabase: requiredEnv('DB_MIGRATE_EXPECTED_DATABASE'),
        expectedRole: requiredEnv('DB_MIGRATE_EXPECTED_ROLE'),
      },
      resolve(__dirname, '../../../migrations'),
    );
    console.log('Database migrations applied.');
  } catch (error) {
    console.error(formatMigrationFailure(error));
    process.exitCode = 1;
  }
}

void main();
