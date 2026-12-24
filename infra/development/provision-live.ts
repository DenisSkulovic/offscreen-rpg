// `pnpm dev:play provision-live <email> [usd]`: creates the signed-up user's Usage account when
// absent, and with an amount sets its live allowance, which is all that live spending needs.
// Migrator login only.
import process from 'node:process';
import { assertLivePlayProvisioning } from './config/play.ts';
import { messageOf } from './errors.ts';
import { openUsage } from './usage-database.ts';
import { parseUsd, provisionLive } from './usage-operator.ts';

async function main([email, usd]: readonly string[]): Promise<void> {
  if (!email) {
    throw new Error('usage: provision-live.ts <email> [usd]');
  }
  const amount = usd === undefined ? undefined : parseUsd(usd);
  assertLivePlayProvisioning(process.cwd());
  const { usage, db, close } = await openUsage();
  try {
    const { rows } = await db.$client.query(
      'SELECT id FROM "user" WHERE email = $1',
      [email],
    );
    const [user] = rows;
    if (user === undefined || rows.length > 1) {
      throw new Error('no signed-up user has that email; sign up first');
    }
    const { accountId, created, limitsSet } = await provisionLive(
      usage,
      db,
      String(user.id),
      amount,
    );
    console.log(
      `${created ? 'Created' : 'Kept'} Usage account ${accountId}; set ${String(limitsSet)} limit(s).`,
    );
    console.log(
      usd === undefined
        ? 'Live spending draws on its live allowance; set one here or in local Admin.'
        : `Its live allowance is now ${usd} USD.`,
    );
  } finally {
    await close();
  }
}

try {
  await main(process.argv.slice(2));
} catch (error) {
  console.error(`dev provision-live: ${messageOf(error)}`);
  process.exitCode = 1;
}
