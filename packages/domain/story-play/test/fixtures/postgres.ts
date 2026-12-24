// The browser tests (apps/web/e2e/support/database.ts) load the compiled file by this path.
import { createTestDatabase } from '@offscreen/db/test-database';

export async function provision() {
  const database = await createTestDatabase();
  return {
    migratorUrl: database.urls.owner,
    runtimeUrl: database.urls.runtime,
    cleanup: () => database.close(),
  };
}
