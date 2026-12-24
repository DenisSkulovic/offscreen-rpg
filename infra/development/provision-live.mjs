// `pnpm dev:play provision-live <email> [usd]`: creates the signed-up user's Usage account when
// absent, and with an amount sets its live allowance, which is all that live spending needs.
// Migrator login only.
import { assertLivePlayProvisioning } from './config/play.mjs';
import { openUsage, parseUsd, provisionLive } from './usage-operator.mjs';

const root = process.cwd();
const [email, usd] = process.argv.slice(2);

async function main() {
  if (!email) throw new Error('usage: provision-live.mjs <email> [usd]');
  const amount = usd === undefined ? undefined : parseUsd(usd);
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
      amount,
    );
    console.log(
      `${created ? 'Created' : 'Kept'} Usage account ${accountId}; set ${limitsSet} limit(s).`,
    );
    console.log(
      amount === undefined
        ? 'Live spending draws on its live allowance; set one here or in local Admin.'
        : `Its live allowance is now ${usd} USD.`,
    );
  } finally {
    await close();
  }
}

main().catch((error) => {
  console.error(`dev provision-live: ${error.message}`);
  process.exitCode = 1;
});
