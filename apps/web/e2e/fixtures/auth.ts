// W6-11 T01 step 5. A fixture-only Better Auth instance in the test process, over the stack's database and
// secret. The API validates the minted cookie through its unchanged instance.
// `testUtils` comes from `better-auth/plugins`: 1.7.5 exports no `./plugins/test-utils` subpath.
import { randomUUID } from 'node:crypto';
import type { BrowserContext } from '@playwright/test';
import { OPERATOR_ID } from '../support/producer-env';
import type { StackState } from '../support/state';
import { loadFrom, openDatabase } from '../support/workspace';

type Cookie = Parameters<BrowserContext['addCookies']>[0][number];

interface TestHelpers {
  createUser(overrides: { id?: string; email: string; name: string }): {
    id: string;
  };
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
  /** Opens a further session for a saved user, as signing in again does. */
  signInAs(context: BrowserContext, userId: string): Promise<void>;
  /** Signs in the one operator, whom the setup saved. */
  signInOperator(context: BrowserContext): Promise<void>;
  saveUser(user: { id?: string; name: string }): Promise<string>;
  /** Closes a user's account, which no operation of the application does yet. */
  closeAccount(userId: string): Promise<void>;
  close(): Promise<void>;
}

export async function createSessions(
  state: Pick<StackState, 'origin' | 'authSecret' | 'fixtureDatabaseUrl'>,
): Promise<Sessions> {
  const authn = 'packages/platform/authn';
  const { authOptions } = await loadFrom<{
    authOptions: (
      db: unknown,
      config: Record<string, string>,
      logger: { warn: () => void; error: () => void },
    ) => Record<string, unknown>;
  }>(authn, './dist/src/index.js', ['authOptions']);
  const { betterAuth } = await loadFrom<{
    betterAuth: (options: Record<string, unknown>) => {
      $context: Promise<{ test: TestHelpers }>;
    };
  }>(authn, 'better-auth', ['betterAuth']);
  const { testUtils } = await loadFrom<{ testUtils: () => unknown }>(
    authn,
    'better-auth/plugins',
    ['testUtils'],
  );

  const database = await openDatabase(state.fixtureDatabaseUrl);
  const auth = betterAuth({
    ...authOptions(
      database.db,
      {
        origin: state.origin,
        secret: state.authSecret,
        githubClientId: 'e2e-unused',
        githubClientSecret: 'e2e-unused',
      },
      { warn: () => undefined, error: () => undefined },
    ),
    plugins: [testUtils()],
  });

  const saveUser: Sessions['saveUser'] = async (user) => {
    const { test } = await auth.$context;
    const { id } = await test.saveUser(
      test.createUser({ ...user, email: `${randomUUID()}@e2e.invalid` }),
    );
    return id;
  };
  const openSession = async (context: BrowserContext, userId: string) => {
    const { test } = await auth.$context;
    await context.addCookies(
      await test.getCookies({ userId, domain: '127.0.0.1' }),
    );
  };

  return {
    async signIn(context, name) {
      const userId = await saveUser({ name });
      await openSession(context, userId);
      return { userId, name };
    },
    signInAs: openSession,
    signInOperator: (context) => openSession(context, OPERATOR_ID),
    saveUser,
    closeAccount: async (userId) => {
      // Our own user ids, which hold letters and digits only.
      await database.db.execute(
        `INSERT INTO account_closure (user_id) VALUES ('${userId}')`,
      );
    },
    close: () => database.close(),
  };
}

export const OPERATOR_NAME = 'E2E Operator';

/** The operator the API was started for, saved once for a run. */
export async function saveOperator(
  state: Parameters<typeof createSessions>[0],
): Promise<void> {
  const sessions = await createSessions(state);
  try {
    await sessions.saveUser({ id: OPERATOR_ID, name: OPERATOR_NAME });
  } finally {
    await sessions.close();
  }
}
