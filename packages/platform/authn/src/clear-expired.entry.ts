import { createDatabase, readDatabaseConfig } from '@offscreen/db';

import { createExpiryService } from './authn.module.js';
import { toFailureCode } from './session/failure-code.rules.js';

/** `pnpm --filter @offscreen/authn clear-expired`: one removal, then exit (AN-84, AN-111). */
async function main(): Promise<void> {
  const database = createDatabase(
    readDatabaseConfig(process.env, 'authn-clear-expired'),
    () => undefined,
  );
  try {
    const removed = await createExpiryService(database.db).removeExpired();
    console.log(JSON.stringify(removed));
  } finally {
    await database.close();
  }
}

main().catch((error: unknown) => {
  console.error(`clear expired sign-ins failed: ${toFailureCode(error)}`);
  process.exitCode = 1;
});
