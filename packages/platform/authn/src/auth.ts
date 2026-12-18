import { validateHeaderValue } from 'node:http';
import { betterAuth } from 'better-auth';
import type { BetterAuthOptions } from 'better-auth';
import { APIError, createAuthMiddleware } from 'better-auth/api';
import { drizzleAdapter } from '@better-auth/drizzle-adapter';
import * as schema from './db/tables.js';
import type { AuthConfig } from './config.js';
import { deriveOwnerTagKey } from './owner-tag.js';
import { deleteExpiredSessions } from './db/queries.js';

/** The Drizzle PostgreSQL client from `@offscreen/db` (`database.db`), as the native adapter accepts it. */
export type AuthDatabase = Parameters<typeof drizzleAdapter>[0];

/** Sign-in only proves who someone is; the GitHub API is never called, so no token is kept. */
const NO_TOKENS = {
  accessToken: null,
  refreshToken: null,
  idToken: null,
  accessTokenExpiresAt: null,
  refreshTokenExpiresAt: null,
};

export function authOptions(db: AuthDatabase, config: AuthConfig) {
  return {
    appName: 'Offscreen RPG',
    baseURL: config.origin,
    basePath: '/api/auth',
    secret: config.secret,
    trustedOrigins: [config.origin],
    // A first sign-in creates the user and its account in one transaction.
    database: drizzleAdapter(db, { provider: 'pg', schema, transaction: true }),
    socialProviders: {
      github: {
        clientId: config.githubClientId,
        clientSecret: config.githubClientSecret,
        scope: ['user:email'],
      },
    },
    account: { accountLinking: { enabled: false } },
    databaseHooks: {
      account: {
        create: {
          before: (account) =>
            Promise.resolve({ data: { ...account, ...NO_TOKENS } }),
        },
        update: {
          before: (account) =>
            Promise.resolve({ data: { ...account, ...NO_TOKENS } }),
        },
      },
      session: {
        create: {
          // Pruning is best effort: a failure never fails the sign-in that carried it.
          after: async () => {
            await deleteExpiredSessions(db).catch(() => undefined);
          },
        },
      },
    },
    session: {
      expiresIn: 60 * 60 * 24 * 7,
      disableSessionRefresh: true,
      cookieCache: { enabled: false },
    },
    advanced: {
      useSecureCookies: config.origin.startsWith('https://'),
      ipAddress: { ipAddressHeaders: ['x-offscreen-client-ip'] },
      ...(config.cookiePrefix ? { cookiePrefix: config.cookiePrefix } : {}),
    },
    rateLimit: { enabled: true, storage: 'database', window: 60, max: 60 },
    logger: { disabled: true },
    telemetry: { enabled: false },
    // Typed API errors still become native responses; anything else reaches the host's
    // sanitized error boundary instead of the SDK's console output.
    onAPIError: { throw: true },
  } satisfies BetterAuthOptions;
}

/** Caller-chosen OAuth inputs the fixed GitHub flow never needs. */
const REFUSED_SIGN_IN_FIELDS = [
  'scopes',
  'additionalParams',
  'loginHint',
  'idToken',
  'additionalData',
] as const;
const REDIRECT_FIELDS = [
  'callbackURL',
  'newUserCallbackURL',
  'errorCallbackURL',
] as const;

/** Refused before any OAuth state exists or the provider is contacted; never echoes the input. */
function refuseSignInInput(body: unknown): void {
  if (typeof body !== 'object' || body === null) {
    return;
  }
  if (REFUSED_SIGN_IN_FIELDS.some((field) => Object.hasOwn(body, field))) {
    throw new APIError('BAD_REQUEST', {
      code: 'SIGN_IN_PARAMETER_REFUSED',
      message: 'Sign-in parameter refused',
    });
  }
  for (const field of REDIRECT_FIELDS) {
    const value: unknown = (body as Record<string, unknown>)[field];
    if (typeof value !== 'string') {
      continue;
    }
    try {
      // The URL later becomes a Location header; a value Node would refuse there is refused now.
      validateHeaderValue('location', value);
    } catch {
      throw new APIError('BAD_REQUEST', {
        code: 'INVALID_REDIRECT_URL',
        message: 'Redirect URL refused',
      });
    }
  }
}

type SessionApi = Pick<
  ReturnType<typeof betterAuth<ReturnType<typeof authOptions>>>['api'],
  'getSession' | 'revokeSession'
>;

const signOutUnavailable = () =>
  new APIError('SERVICE_UNAVAILABLE', {
    code: 'SIGN_OUT_UNAVAILABLE',
    message: 'Sign-out could not be confirmed',
  });

/**
 * Runs before native sign-out, which itself ignores a failed deletion. A valid current session
 * must be confirmed revoked first; any failure or doubt answers 503 and leaves the cookie, so the
 * browser can retry. An absent or invalid session lets native sign-out clear the stale cookie.
 */
async function revokeCurrentSession(
  api: SessionApi,
  headers: Headers | undefined,
): Promise<void> {
  if (!headers) {
    throw signOutUnavailable();
  }
  try {
    const current = await api.getSession({
      headers,
      query: { disableCookieCache: true, disableRefresh: true },
    });
    if (!current) {
      return;
    }
    // Native revocation deletes the row and reads it back; the token is the server-resolved one.
    const revoked = await api.revokeSession({
      headers,
      body: { token: current.session.token },
    });
    if (revoked.status) {
      return;
    }
  } catch {
    // Lookup, deletion or nested authorization failed: the outcome is not confirmed.
  }
  throw signOutUnavailable();
}

export function createAuth(db: AuthDatabase, config: AuthConfig) {
  const auth = betterAuth({
    ...authOptions(db, config),
    hooks: {
      before: createAuthMiddleware(async (ctx): Promise<void> => {
        if (ctx.path === '/sign-in/social') {
          refuseSignInInput(ctx.body);
        } else if (ctx.path === '/sign-out') {
          await revokeCurrentSession(sessionApi(), ctx.headers);
        }
      }),
    },
  });
  // Read after construction; the hook only runs once a request arrives.
  const sessionApi = (): SessionApi => auth.api;
  return Object.assign(auth, {
    ownerTagKey: deriveOwnerTagKey(config.secret),
  });
}

/** What the host needs from an instance; keeps option-specific generics out of its signatures. */
export type Auth = Pick<
  ReturnType<typeof createAuth>,
  'handler' | 'api' | 'ownerTagKey'
>;
