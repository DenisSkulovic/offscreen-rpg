import { createDatabase, readDatabaseConfig } from '@offscreen/db';
import { createApp } from './app.js';
import { readConfig } from './config/env.schema.js';
import { createAuth } from './modules/auth/auth.js';
import { readAuthConfig } from './modules/auth/config.js';
import { apiRuntimeLogger, classifyRuntimeError } from './runtime-logging.js';

async function main(): Promise<void> {
  const config = readConfig(process.env);
  const authConfig = readAuthConfig(process.env);
  const database = createDatabase(readDatabaseConfig(process.env), () =>
    apiRuntimeLogger.emit('api.database.background_error', {}),
  );
  let app: Awaited<ReturnType<typeof createApp>> | undefined;
  try {
    app = await createApp(
      database,
      createAuth(database, authConfig),
      authConfig.origin,
    );
    app.enableShutdownHooks();
    await app.listen(config.port, config.host);
  } catch (error) {
    // The app's own shutdown closes the database; close it directly only if the app never existed.
    await (app ? app.close() : database.close()).catch(() => undefined);
    throw error;
  }
}

main().catch((error: unknown) => {
  apiRuntimeLogger.emit('api.runtime.startup_failed', {
    stage: 'startup',
    errorKind: classifyRuntimeError(error),
  });
  process.exitCode = 1;
});
