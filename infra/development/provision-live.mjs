// `pnpm dev:play provision-live <email>`: gives an existing signed-up user an enabled Usage
// account with a zero live allowance. Existing accounts and limits are kept; a disabled account
// is refused. Sets no platform limit, so nothing can be spent live until `activate-live`.
// Migrator login only.
import { assertLivePlayProvisioning } from './config.mjs';
import { openUsage, provisionLive } from './usage-operator.mjs';

const root = process.cwd();
const email = process.argv[2];

async function main() {
  if (!email) throw new Error('usage: provision-live.mjs <email>');
  assertLivePlayProvisioning(root);
  const { usage, db, close } = await openUsage(root);
  try {
    const users = await db.$client.query(
      'SELECT id FROM "user" WHERE email = $1',
      [email],
    );
    if (users.rowCount !== 1) {
      throw new Error('no signed-up user has that email; sign up first');
    }
    const { accountId, created, limitsSet } = await provisionLive(
      usage,
      db,
      users.rows[0].id,
    );
    console.log(
      `${created ? 'Created and enabled' : 'Kept'} Usage account ${accountId}; set ${limitsSet} limit(s).`,
    );
    console.log(
      'Its live allowance is zero until you raise it in local Admin; live spending needs activate-live.',
    );
  } finally {
    await close();
  }
}

main().catch((error) => {
  console.error(`dev provision-live: ${error.message}`);
  process.exitCode = 1;
});
