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
const options = authOptions(
  database.db,
  {
    origin: 'http://localhost:3000',
    secret: 'offline-schema-generation-placeholder-only',
    githubClientId: 'offline',
    githubClientSecret: 'offline',
  },
  { warn: () => undefined, error: () => undefined },
);

// The SDK declares no index on the expiry, by which each sign-in removes what expired (AN-109).
const byExpiry = { fields: {}, indexes: [{ fields: ['expiresAt'] as const }] };
export const auth = betterAuth({
  ...options,
  plugins: [
    ...(options.plugins ?? []),
    {
      id: 'expiry-indexes',
      schema: { session: byExpiry, verification: byExpiry },
    },
  ],
});
