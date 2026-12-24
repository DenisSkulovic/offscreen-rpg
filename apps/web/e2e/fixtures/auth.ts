// W6-11 T01 step 5. A fixture-only Better Auth instance in the test process, over the stack's database and
// secret. The API validates the minted cookie through its unchanged instance.
// `testUtils` comes from `better-auth/plugins`: 1.7.5 exports no `./plugins/test-utils` subpath.
import { randomUUID } from 'node:crypto';
import type { BrowserContext } from '@playwright/test';
import type { StackState } from '../support/state';
import { loadFrom, openDatabase } from '../support/workspace';

type Cookie = Parameters<BrowserContext['addCookies']>[0][number];

interface TestHelpers {
  createUser(overrides: { email: string; name: string }): { id: string };
  saveUser(user: { id: string }): Promise<{ id: string }>;
  getCookies(options: { userId: string; domain: string }): Promise<Cookie[]>;
}

interface TestUser {
  readonly userId: string;
  readonly name: string;
}

export interface Sessions {
  /** Saves a new user and puts its session cookie into the context. */
  signIn(context: BrowserContext, name: string): Promise<TestUser>;
  close(): Promise<void>;
}

export function createSessions(
  state: Pick<StackState, 'origin' | 'authSecret' | 'fixtureDatabaseUrl'>,
): Sessions {
  const authn = 'packages/platform/authn';
  const { authOptions } = loadFrom<{
    authOptions: (
      db: unknown,
      config: Record<string, string>,
    ) => Record<string, unknown>;
  }>(authn, './dist/src/index.js', ['authOptions']);
  const { betterAuth } = loadFrom<{
    betterAuth: (options: Record<string, unknown>) => {
      $context: Promise<{ test: TestHelpers }>;
    };
  }>(authn, 'better-auth', ['betterAuth']);
  const { testUtils } = loadFrom<{ testUtils: () => unknown }>(
    authn,
    'better-auth/plugins',
    ['testUtils'],
  );

  const database = openDatabase(state.fixtureDatabaseUrl);
  const auth = betterAuth({
    ...authOptions(database.db, {
      origin: state.origin,
      secret: state.authSecret,
      githubClientId: 'e2e-unused',
      githubClientSecret: 'e2e-unused',
    }),
    plugins: [testUtils()],
  });

  return {
    async signIn(context, name) {
      const { test } = await auth.$context;
      const { id: userId } = await test.saveUser(
        test.createUser({ name, email: `${randomUUID()}@e2e.invalid` }),
      );
      await context.addCookies(
        await test.getCookies({ userId, domain: '127.0.0.1' }),
      );
      return { userId, name };
    },
    close: () => database.close(),
  };
}
