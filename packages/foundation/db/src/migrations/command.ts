import type { MigrationTarget } from './migrate';
import { describeMigrationFailure } from './errors';

/** The explicit migrator target: nothing is inferred from runtime credentials or defaults. */
const VARIABLES = [
  'DATABASE_URL',
  'DB_MIGRATE_EXPECTED_DATABASE',
  'DB_MIGRATE_EXPECTED_ROLE',
] as const;

/** The migrate command: what one run of it did, and the one line it prints. */
export async function runMigrateCommand(
  env: Readonly<Record<string, string | undefined>>,
  apply: (target: MigrationTarget) => Promise<void>,
): Promise<{ applied: boolean; line: string }> {
  const {
    DATABASE_URL: connectionString,
    DB_MIGRATE_EXPECTED_DATABASE: expectedDatabase,
    DB_MIGRATE_EXPECTED_ROLE: expectedRole,
  } = env;
  if (!connectionString || !expectedDatabase || !expectedRole) {
    const missing = VARIABLES.filter((name) => !env[name]);
    return {
      applied: false,
      line: `Migration not started: ${missing.join(', ')} not set.`,
    };
  }
  try {
    await apply({ connectionString, expectedDatabase, expectedRole });
    return { applied: true, line: 'Database migrations applied.' };
  } catch (error) {
    return { applied: false, line: describeMigrationFailure(error) };
  }
}
