import { drizzleAdapter } from '@better-auth/drizzle-adapter';
import type { Db } from '@offscreen/db';
import type { BetterAuthOptions } from 'better-auth';
import { betterAuth } from 'better-auth';
import { createAuthMiddleware } from 'better-auth/api';

import type { AuthConfig } from '../config/auth-config.rules.js';
import * as schema from '../db/auth.table.js';
import { deriveAccountTagKey } from '../session/account-tag.rules.js';
import { deriveOwnerTagKey } from '../session/owner-tag.rules.js';
import type { SessionService } from '../session/session.service.js';
import type { FailedCallbackClient } from './failed-callback.client.js';
import { isPossibleState, refuseSignInInput } from './sign-in.rules.js';

/** What a host needs of the instance. */
export type Auth = Pick<
  ReturnType<typeof betterAuth<BetterAuthOptions>>,
  'handler' | 'api'
> & { readonly ownerTagKey: Buffer; readonly accountTagKey: Buffer };

const SESSION_LIFETIME_SECONDS = 7 * 24 * 60 * 60;
/** Sign-in only proves who someone is: GitHub is not asked again, so no token is kept (AN-50). */
const NO_TOKENS = {
  accessToken: null,
  refreshToken: null,
  idToken: null,
  accessTokenExpiresAt: null,
  refreshTokenExpiresAt: null,
};

/** Sets up the one Better Auth instance: GitHub sign-in over sessions stored in the database. */
export class BetterAuthClient {
  constructor(
    private readonly db: Db,
    private readonly config: AuthConfig,
    private readonly sessions: Pick<
      SessionService,
      'revokeCurrentSession' | 'removeExpired'
    >,
    private readonly failedCallback: Pick<FailedCallbackClient, 'createHook'>,
  ) {}

  /** The instance the host mounts, with what runs before and after the SDK's own operations. */
  createInstance(): Auth {
    const { handler, api } = betterAuth<BetterAuthOptions>({
      ...this.options(),
      hooks: {
        before: createAuthMiddleware(async (context) => {
          if (context.path === '/sign-in/social') {
            refuseSignInInput(context.body, this.config.origin);
          }
          const state: unknown = context.query?.state;
          if (
            context.path === '/callback/:id' &&
            typeof state === 'string' &&
            !isPossibleState(state)
          ) {
            // Before the SDK looks it up: it answers an empty state as it does an unknown one.
            return { context: { query: { ...context.query, state: '' } } };
          }
          if (context.path === '/sign-out') {
            await this.sessions.revokeCurrentSession(context.headers);
          }
        }),
        after: this.failedCallback.createHook(),
      },
    });
    return {
      handler,
      api,
      ownerTagKey: deriveOwnerTagKey(this.config.secret),
      accountTagKey: deriveAccountTagKey(this.config.secret),
    };
  }

  /** The options of the instance, without the request hook (AN-86). */
  options(): BetterAuthOptions {
    const { origin, secret, cookiePrefix } = this.config;
    return {
      baseURL: origin,
      basePath: '/api/auth',
      secret,
      trustedOrigins: [origin],
      // A first sign-in creates the user and its association in one transaction (AN-10).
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
            before: async (account) => await this.withoutTokens(account),
          },
          update: {
            before: async (account) => await this.withoutTokens(account),
          },
        },
        session: {
          create: {
            after: async () => {
              await this.sessions.removeExpired();
            },
          },
        },
      },
      // The SDK's own removal fails the callback that carries it; ours does not (AN-84).
      verification: { disableCleanup: true },
      session: {
        expiresIn: SESSION_LIFETIME_SECONDS,
        disableSessionRefresh: true,
        cookieCache: { enabled: false },
      },
      advanced: {
        useSecureCookies: origin.startsWith('https://'),
        ipAddress: { ipAddressHeaders: ['x-offscreen-client-ip'] },
        ...(cookiePrefix === undefined ? {} : { cookiePrefix }),
      },
      // On by itself in production. The host limits these operations before they get here (AN-90).
      rateLimit: { enabled: false },
      logger: { disabled: true },
      telemetry: { enabled: false },
      // The SDK's refusals still become responses. Anything else reaches the host's sanitized
      // error instead of the SDK's console output (AN-16, AN-44). A callback that knows no error
      // URL of its start goes to the sign-in page instead of a page of the SDK (AN-93).
      onAPIError: { throw: true, errorURL: `${origin}/sign-in` },
    };
  }
  private async withoutTokens<Account extends object>(
    account: Account,
  ): Promise<{ readonly data: Account & typeof NO_TOKENS }> {
    return await Promise.resolve({ data: { ...account, ...NO_TOKENS } });
  }
}
