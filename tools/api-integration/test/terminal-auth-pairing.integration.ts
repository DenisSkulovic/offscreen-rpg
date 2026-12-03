import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';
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
import { createHash } from 'node:crypto';
import { requireCookie } from './helpers/require.js';

const databaseURL = process.env['DATABASE_TEST_URL'];
if (!databaseURL || new URL(databaseURL).pathname !== '/offscreen_auth_test') {
  throw new Error(
    'DATABASE_TEST_URL must target the disposable offscreen_auth_test database.',
  );
}

const origin = 'http://127.0.0.1:3198';
const fixtureSecret = 'integration-only-not-a-runtime-secret-1234';

async function withTerminalAuthApp(
  run: (context: {
    database: Database;
    cookie: string;
    user: { id: string; name: string; email: string };
    apiOrigin: string;
  }) => Promise<void>,
) {
  const config = readDatabaseConfig({ DATABASE_URL: databaseURL });
  await applyMigrations(
    config,
    fileURLToPath(
      new URL('../../../../packages/foundation/db/migrations', import.meta.url),
    ),
  );
  const database = createDatabase(config, () => {});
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
      secret: fixtureSecret,
      githubClientId: 'test-client',
      githubClientSecret: 'test-secret',
    }),
    plugins: [strictUtilities],
  });
  const app = await createApp(database, auth, origin);
  const helpers = (await auth.$context).test as Awaited<
    ReturnType<typeof utilities.init>
  >['context']['test'];
  const user = await helpers.saveUser(
    helpers.createUser({ name: 'Terminal Player' }),
  );
  try {
    await app.listen(3198, '127.0.0.1');
    const login = await helpers.login({ userId: user.id });
    const cookie = requireCookie(login.headers);
    await run({ database, cookie, user, apiOrigin: origin });
  } finally {
    await database.db.$client.query(
      'DELETE FROM terminal_access_token WHERE user_id = $1',
      [user.id],
    );
    await helpers.deleteUser(user.id);
    await app.close();
    await database.close();
  }
}

function digestTerminalAccessToken(token: string): string {
  return createHash('sha256').update(Buffer.from(token, 'utf8')).digest('hex');
}

async function seedAccessToken(
  database: Database,
  userId: string,
): Promise<{ token: string; expiresAt: string }> {
  const raw = randomBytes(32).toString('base64url');
  const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);
  await database.db.$client.query(
    `INSERT INTO terminal_access_token (token_hash, user_id, scope, expires_at)
     VALUES ($1, $2, 'player-story', $3)`,
    [digestTerminalAccessToken(raw), userId, expiresAt.toISOString()],
  );
  return { token: raw, expiresAt: expiresAt.toISOString() };
}

test(
  'terminal token introspection and revocation (issuance retired)',
  { concurrency: false },
  async () => {
    await withTerminalAuthApp(async ({ database, user, apiOrigin }) => {
      const { token, expiresAt } = await seedAccessToken(database, user.id);

      const whoami = await fetch(
        `${apiOrigin}/api/terminal-auth/tokens/current`,
        { headers: { authorization: `Bearer ${token}` } },
      );
      assert.equal(whoami.status, 200);
      assert.deepEqual(await whoami.json(), {
        userId: user.id,
        displayName: user.name,
        scope: 'player-story',
        expiresAt,
      });

      const ambiguous = await fetch(
        `${apiOrigin}/api/terminal-auth/tokens/current`,
        {
          headers: {
            authorization: `Bearer ${token}`,
            cookie: 'better-auth.session_token=x',
          },
        },
      );
      assert.equal(ambiguous.status, 401);
      assert.deepEqual(await ambiguous.json(), { code: 'ambiguous_credentials' });

      const revoke = await fetch(
        `${apiOrigin}/api/terminal-auth/tokens/current`,
        {
          method: 'DELETE',
          headers: { authorization: `Bearer ${token}` },
        },
      );
      assert.equal(revoke.status, 204);

      const after = await fetch(
        `${apiOrigin}/api/terminal-auth/tokens/current`,
        { headers: { authorization: `Bearer ${token}` } },
      );
      assert.equal(after.status, 401);
    });
  },
);

test('retired pairing routes are not registered', async () => {
  await withTerminalAuthApp(async ({ apiOrigin }) => {
    const response = await fetch(`${apiOrigin}/api/terminal-auth/pairings`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        origin: apiOrigin,
      },
      body: JSON.stringify({ challengeSha256: 'a'.repeat(64), label: 'x' }),
    });
    assert.equal(response.status, 404);
  });
});