import { betterAuth } from 'better-auth';
import type { BetterAuthOptions } from 'better-auth';
import { drizzleAdapter } from '@better-auth/drizzle-adapter';
import * as schema from './db/tables.js';
import type { AuthConfig } from './config.js';
import { deriveOwnerTagKey } from './owner-tag.js';

/** The Drizzle PostgreSQL client from `@offscreen/db` (`database.db`), as the native adapter accepts it. */
export type AuthDatabase = Parameters<typeof drizzleAdapter>[0];

export function authOptions(db: AuthDatabase, config: AuthConfig) {
  return {
    appName: 'Offscreen RPG',
    baseURL: config.origin,
    basePath: '/api/auth',
    secret: config.secret,
    trustedOrigins: [config.origin],
    database: drizzleAdapter(db, { provider: 'pg', schema }),
    socialProviders: {
      github: {
        clientId: config.githubClientId,
        clientSecret: config.githubClientSecret,
        scope: ['user:email'],
      },
    },
    account: { accountLinking: { enabled: false }, encryptOAuthTokens: true },
    session: {
      expiresIn: 60 * 60 * 24 * 7,
      updateAge: 60 * 60 * 24,
      cookieCache: { enabled: false },
    },
    advanced: {
      useSecureCookies: config.origin.startsWith('https://'),
      ipAddress: { ipAddressHeaders: ['x-offscreen-client-ip'] },
      ...(config.cookiePrefix ? { cookiePrefix: config.cookiePrefix } : {}),
    },
    rateLimit: { enabled: true, storage: 'database', window: 60, max: 60 },
    logger: { disabled: true },
  } satisfies BetterAuthOptions;
}

export function createAuth(db: AuthDatabase, config: AuthConfig) {
  return Object.assign(betterAuth(authOptions(db, config)), {
    ownerTagKey: deriveOwnerTagKey(config.secret),
  });
}

/** What the host needs from an instance; keeps option-specific generics out of its signatures. */
export type Auth = Pick<
  ReturnType<typeof createAuth>,
  'handler' | 'api' | 'ownerTagKey'
>;
