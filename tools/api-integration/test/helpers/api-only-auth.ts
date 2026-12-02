import { fileURLToPath } from 'node:url';
import { betterAuth } from 'better-auth';
import { testUtils } from 'better-auth/plugins';
import {
  createDatabase,
  readDatabaseConfig,
  type Database,
} from '@offscreen/db';
import { applyMigrations } from '@offscreen/db/migrate';
import { createApp } from '@offscreen/api/app';
import { authOptions } from '@offscreen/api/auth';
import { requireCookie } from './require.js';

const databaseURL = process.env['DATABASE_TEST_URL'];
if (!databaseURL || new URL(databaseURL).pathname !== '/offscreen_auth_test') {
  throw new Error(
    'DATABASE_TEST_URL must target the disposable offscreen_auth_test database.',
  );
}

/** Test-only host discriminant for NEXT-E1 qualification (Q1); omitted keeps the 3199 legacy fixture. */
export type WebE1Mode = 'plain' | 'fixed-disabled' | 'fixed-admitted';

export type ApiOnlyAuthOptions = { webE1Mode?: WebE1Mode };

const WEB_E1_API_ORIGIN = 'http://127.0.0.1:3001';
const WEB_E1_CONFIGURED_ORIGIN = 'http://127.0.0.1:3100';
const FIXTURE_SECRET = 'integration-only-not-a-runtime-secret-1234';

export type ApiOnlyAuth = {
  database: Database;
  /** Configured (Origin header) origin; legacy callers keep 127.0.0.1:3199. */
  origin: string;
  /** Direct API loopback origin; equals origin for the legacy fixture. */
  apiOrigin: string;
  auth: {
    $context: Promise<{
      internalAdapter: {
        updateSession: (
          token: string,
          data: { expiresAt: Date; updatedAt?: Date },
        ) => Promise<unknown>;
      };
    }>;
  };
  helpers: {
    login: (args: {
      userId: string;
    }) => Promise<{ headers: Headers; token: string }>;
  };
  user: { id: string; name: string; email: string };
  otherUser: { id: string; name: string; email: string };
  cookie: string;
  otherCookie: string;
};

/** Nest + Better Auth only (no Next/Temporal). For Admin session proofs. */
export async function withApiOnlyAuth(
  run: (context: ApiOnlyAuth) => Promise<void>,
  options: ApiOnlyAuthOptions = {},
) {
  const mode = options.webE1Mode;
  const config = readDatabaseConfig({ DATABASE_URL: databaseURL });
  await applyMigrations(
    config,
    fileURLToPath(
      new URL('../../../../../packages/foundation/db/migrations', import.meta.url),
    ),
  );
  const database = createDatabase(config, () => {});
  const origin = mode ? WEB_E1_CONFIGURED_ORIGIN : 'http://127.0.0.1:3199';
  const apiOrigin = mode ? WEB_E1_API_ORIGIN : origin;
  const listenPort = mode ? 3001 : 3199;
  const utilities = testUtils();
  const strictUtilities = {
    ...utilities,
    init(context: Parameters<typeof utilities.init>[0]) {
      const result = utilities.init(context);
      return { ...result, options: result.options ?? {} };
    },
  };
  const auth = betterAuth({
    ...authOptions(database, {
      origin,
      secret: FIXTURE_SECRET,
      githubClientId: 'test-client',
      githubClientSecret: 'test-secret',
    }),
    plugins: [strictUtilities],
  });
  const helpers = (await auth.$context).test;
  type FixtureUser = { id: string; name: string; email: string };
  let app: Awaited<ReturnType<typeof createApp>> | undefined;
  let user!: FixtureUser;
  let otherUser!: FixtureUser;
  const created: string[] = [];
  const provisionUsers = async () => {
    user = await helpers.saveUser(
      helpers.createUser({ name: 'Staff Candidate' }),
    );
    created.push(user.id);
    otherUser = await helpers.saveUser(
      helpers.createUser({ name: 'Ordinary Player' }),
    );
    created.push(otherUser.id);
  };
  try {
    if (mode) {
      // Real synthetic users exist before the host so the fixed resolver can name one.
      await provisionUsers();
      const selectedUser = user;
      const fixedIdentity = {
        identity: { requireUser: async () => selectedUser },
      };
      app = await createApp(database, auth, origin, {
        databaseConfig: config,
        webOwnerHmacSecret: FIXTURE_SECRET,
        terminalPairingHmacSecret: FIXTURE_SECRET,
        ...(mode === 'plain' ? {} : fixedIdentity),
        ...(mode === 'fixed-admitted'
          ? { webV1LocalFixedIdentity: true as const }
          : {}),
      });
    } else {
      app = await createApp(database, auth, origin);
      await provisionUsers();
    }
    await app.listen(listenPort, '127.0.0.1');
    const login = await helpers.login({ userId: user.id });
    const cookie = requireCookie(login.headers);
    const otherLogin = await helpers.login({ userId: otherUser.id });
    const otherCookie = requireCookie(otherLogin.headers);
    await run({
      database,
      origin,
      apiOrigin,
      auth,
      helpers,
      user,
      otherUser,
      cookie,
      otherCookie,
    });
  } finally {
    const userIds = created;
    await database.db.$client.query(
      `DELETE FROM admin_case_link WHERE case_id IN (
         SELECT id FROM admin_case WHERE created_by_staff_id IN (
           SELECT id FROM admin_staff_principal WHERE auth_user_id = ANY($1::text[])
         ) OR assigned_staff_id IN (
           SELECT id FROM admin_staff_principal WHERE auth_user_id = ANY($1::text[])
         )
       )`,
      [userIds],
    );
    await database.db.$client.query(
      `DELETE FROM admin_case WHERE created_by_staff_id IN (
         SELECT id FROM admin_staff_principal WHERE auth_user_id = ANY($1::text[])
       ) OR assigned_staff_id IN (
         SELECT id FROM admin_staff_principal WHERE auth_user_id = ANY($1::text[])
       )`,
      [userIds],
    );
    await database.db.$client.query(
      `DELETE FROM admin_audit_event WHERE auth_user_id = ANY($1::text[])
         OR staff_principal_id IN (
           SELECT id FROM admin_staff_principal WHERE auth_user_id = ANY($1::text[])
         )`,
      [userIds],
    );
    await database.db.$client.query(
      `DELETE FROM admin_staff_session WHERE staff_principal_id IN (
         SELECT id FROM admin_staff_principal WHERE auth_user_id = ANY($1::text[])
       )`,
      [userIds],
    );
    await database.db.$client.query(
      `DELETE FROM admin_capability_assignment WHERE staff_principal_id IN (
         SELECT id FROM admin_staff_principal WHERE auth_user_id = ANY($1::text[])
       )`,
      [userIds],
    );
    await database.db.$client.query(
      `DELETE FROM admin_staff_principal WHERE auth_user_id = ANY($1::text[])`,
      [userIds],
    );
    for (const id of [...userIds].reverse()) await helpers.deleteUser(id);
    await app?.close();
    await database.close();
  }
}
