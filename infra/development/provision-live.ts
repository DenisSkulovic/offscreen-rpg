// `pnpm dev:play provision-live <email> [usd]`: creates the signed-up user's Usage account when
// absent, and with an amount sets its live allowance, which is all that live spending needs.
// Migrator login only.
import process from 'node:process';
import { assertLivePlayProvisioning } from './config/play.ts';
import { messageOf } from './errors.ts';
import { openUsage } from './usage-database.ts';
import { parseUsd, provisionLive, signedUpUserId } from './usage-operator.ts';

async function main([email, usd]: readonly string[]): Promise<void> {
  if (!email) {
    throw new Error('usage: provision-live.ts <email> [usd]');
  }
  const amount = usd === undefined ? undefined : parseUsd(usd);
  assertLivePlayProvisioning(process.cwd());
  const { usage, db, users, close } = await openUsage();
  try {
    const { accountId, created, limitsSet } = await provisionLive(
      usage,
      db,
      await signedUpUserId(users, email),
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
