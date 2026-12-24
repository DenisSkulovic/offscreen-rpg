// `pnpm dev:play provision-scripted`: the simulated limits scripted stories need. Safe to
// repeat; never touches live limits. Migrator login only.
import { playConfigured } from './config/play-files.mjs';
import { openUsage, provisionScripted } from './usage-operator.mjs';

const root = process.cwd();

async function main() {
  if (!playConfigured(root)) {
    throw new Error('run first: pnpm dev:play prepare <worker-health-port>');
  }
  const { usage, db, close } = await openUsage(root);
  try {
    const set = await provisionScripted(usage, db);
    console.log(
      set === 0
        ? 'Scripted limits already set; nothing changed.'
        : `Set ${set} scripted limit(s); existing limits and live are unchanged.`,
    );
  } finally {
    await close();
  }
}

main().catch((error) => {
  console.error(`dev provision-scripted: ${error.message}`);
  process.exitCode = 1;
});
