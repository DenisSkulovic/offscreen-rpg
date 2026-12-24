import { scriptedDatabase } from '@offscreen/db/testing';
import { betterAuth } from 'better-auth';
import { authOptions } from '../src/authn.module.js';

// Schema generation is offline: no database is ever touched and the credentials are
// placeholders, never runtime values.
export const auth = betterAuth(
  authOptions(scriptedDatabase().db, {
    origin: 'http://localhost:3000',
    secret: 'offline-schema-generation-placeholder-only',
    githubClientId: 'offline',
    githubClientSecret: 'offline',
  }),
);
