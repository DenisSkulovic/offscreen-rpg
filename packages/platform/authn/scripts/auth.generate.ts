import { createDatabase, readDatabaseConfig } from '@offscreen/db';
import { betterAuth } from 'better-auth';
import { authOptions } from '../src/authn.module.js';

// Schema generation is offline: nothing connects to the database, and it and the credentials are
// placeholders, never runtime values.
const database = createDatabase(
  readDatabaseConfig({
    DATABASE_URL: 'postgres://offline@127.0.0.1:1/offline',
  }),
  () => undefined,
);
export const auth = betterAuth(
  authOptions(
    database.db,
    {
      origin: 'http://localhost:3000',
      secret: 'offline-schema-generation-placeholder-only',
      githubClientId: 'offline',
      githubClientSecret: 'offline',
    },
    { warn: () => undefined, error: () => undefined },
  ),
);
