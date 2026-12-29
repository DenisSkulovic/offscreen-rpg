// The migrator's database, Usage's administration services and the sign-in package's users, for the
// provisioning scripts. All come from the built packages, as the applications use them.
import process from 'node:process';
import type {
  OperatorDatabase,
  UsageAdministration,
} from './usage-administration.ts';

/** Opens the database that `DATABASE_URL` names. */
export async function openUsage(): Promise<{
  usage: UsageAdministration;
  db: OperatorDatabase;
  users: { findUserIdByEmail: (email: string) => Promise<string | undefined> };
  close: () => Promise<void>;
}> {
  const { createDatabase, readDatabaseConfig } =
    await import('../../packages/foundation/db/dist/src/index.js');
  const { createAdministrationServices } =
    await import('../../packages/commerce/usage/dist/src/public/administration.index.js');
  const { createUserDirectory } =
    await import('../../packages/platform/authn/dist/src/index.js');
  const database = createDatabase(
    readDatabaseConfig({ ...process.env, DB_POOL_MAX: '1' }),
    () => undefined,
  );
  return {
    usage: createAdministrationServices(),
    db: database.db,
    users: createUserDirectory(database.db),
    close: () => database.close(),
  };
}
