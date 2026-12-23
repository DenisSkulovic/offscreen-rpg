import { betterAuth } from 'better-auth';
import type { BetterAuthOptions } from 'better-auth';
import { createAuthMiddleware } from 'better-auth/api';
import { drizzleAdapter } from '@better-auth/drizzle-adapter';
import type { AuthConfig } from '../config/auth-config.rules.js';
import * as schema from '../db/auth.table.js';
import type { AuthDatabase } from '../db/drizzle.mapper.js';
import { deriveOwnerTagKey } from '../session/owner-tag.rules.js';
import type { SessionService } from '../session/session.service.js';
import { refuseSignInInput } from './sign-in.rules.js';

/** Sign-in only proves who someone is; the GitHub API is never called, so no token is kept. */
const NO_TOKENS = {
  accessToken: null,
  refreshToken: null,
  idToken: null,
  accessTokenExpiresAt: null,
  refreshTokenExpiresAt: null,
};

/** The one native Better Auth instance: GitHub sign-in over database-backed cookie sessions. */
export class BetterAuthClient {
  constructor(
    private readonly db: AuthDatabase,
    private readonly config: AuthConfig,
    /** The hooks run only when a request or a write arrives. */
    private readonly sessions: Pick<
      SessionService,
      'revokeCurrentSession' | 'removeExpiredSessions'
    >,
  ) {}

  /** The instance the host mounts, with the refusals that run before the native endpoints. */
  createInstance() {
    const auth = betterAuth({
      ...this.options(),
      hooks: {
        before: createAuthMiddleware(async (ctx): Promise<void> => {
          if (ctx.path === '/sign-in/social') {
            refuseSignInInput(ctx.body);
          } else if (ctx.path === '/sign-out') {
            await this.sessions.revokeCurrentSession(ctx.headers);
          }
        }),
      },
    });
    return Object.assign(auth, {
      ownerTagKey: deriveOwnerTagKey(this.config.secret),
    });
  }

  /** The fixed options, without the request hook. */
  options() {
    return {
      appName: 'Offscreen RPG',
      baseURL: this.config.origin,
      basePath: '/api/auth',
      secret: this.config.secret,
      trustedOrigins: [this.config.origin],
      // A first sign-in creates the user and its account in one transaction.
      database: drizzleAdapter(this.db, {
        provider: 'pg',
        schema,
        transaction: true,
      }),
      socialProviders: {
        github: {
          clientId: this.config.githubClientId,
          clientSecret: this.config.githubClientSecret,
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
              await this.sessions
                .removeExpiredSessions()
                .catch(() => undefined);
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
        useSecureCookies: this.config.origin.startsWith('https://'),
        ipAddress: { ipAddressHeaders: ['x-offscreen-client-ip'] },
        ...(this.config.cookiePrefix
          ? { cookiePrefix: this.config.cookiePrefix }
          : {}),
      },
      rateLimit: { enabled: true, storage: 'database', window: 60, max: 60 },
      logger: { disabled: true },
      telemetry: { enabled: false },
      // Typed API errors still become native responses; anything else reaches the host's
      // sanitized error boundary instead of the SDK's console output.
      onAPIError: { throw: true },
    } satisfies BetterAuthOptions;
  }
}

/** What the host needs from an instance; keeps option-specific generics out of its signatures. */
export type Auth = Pick<
  ReturnType<BetterAuthClient['createInstance']>,
  'handler' | 'api' | 'ownerTagKey'
>;
