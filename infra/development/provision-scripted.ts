// `pnpm dev:play provision-scripted`: the simulated limits scripted stories need. Safe to
// repeat; never touches live limits. Migrator login only.
import process from 'node:process';
import { playConfigured } from './config/play-files.ts';
import { messageOf } from './errors.ts';
import { openUsage } from './usage-database.ts';
import { provisionScripted } from './usage-operator.ts';

async function main(): Promise<void> {
  if (!playConfigured(process.cwd())) {
    throw new Error('run first: pnpm dev:play prepare <worker-health-port>');
  }
  const { usage, db, close } = await openUsage();
  try {
    const set = await provisionScripted(usage, db);
    console.log(
      set === 0
        ? 'Scripted limits already set; nothing changed.'
        : `Set ${String(set)} scripted limit(s); existing limits and live are unchanged.`,
    );
  } finally {
    await close();
  }
}

try {
  await main();
} catch (error) {
  console.error(`dev provision-scripted: ${messageOf(error)}`);
  process.exitCode = 1;
}
