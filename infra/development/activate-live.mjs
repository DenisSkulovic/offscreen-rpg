// `pnpm dev:play activate-live`: the owner's explicit step that makes live spending possible.
// Sets the approved live platform limits where absent, after the operator approves this
// database and those amounts; never changes an existing limit. Migrator login only.
import {
  assertLivePlayProvisioning,
  validateLivePlayRoute,
} from './config.mjs';
import {
  activateLive,
  activationDigest,
  confirmTyped,
  missingLivePlatformLimits,
  openUsage,
  readLivePlatformLimits,
} from './usage-operator.mjs';

const root = process.cwd();
const usd = (micro) => `${Number(micro) / 1e6} USD`;

async function main() {
  const { target } = assertLivePlayProvisioning(root);
  const { route } = await validateLivePlayRoute(root);
  const { usage, db, close } = await openUsage(root);
  try {
    const existing = await readLivePlatformLimits(usage, db);
    for (const [window, amount] of Object.entries(existing)) {
      console.log(
        `Live platform ${window} limit is already ${usd(amount)}; kept.`,
      );
    }
    const amounts = missingLivePlatformLimits(existing);
    if (Object.keys(amounts).length === 0) {
      console.log('Live is already active; nothing changed.');
      return;
    }
    console.log(
      `Database: ${target.database} (${target.project}, ${target.role})`,
    );
    console.log(`Route: ${route.providerId} ${route.modelId}`);
    for (const [window, amount] of Object.entries(amounts)) {
      console.log(`Set live platform ${window} limit: ${usd(amount)}`);
    }
    const digest = activationDigest(target, amounts);
    console.log('Activation digest:');
    console.log(digest);
    const approved =
      process.env.OFFSCREEN_LIVE_ACTIVATE_APPROVE === digest ||
      (await confirmTyped('Type the activation digest to approve: ', digest));
    if (!approved)
      throw new Error('operator did not approve the activation digest');
    const set = await activateLive(usage, db);
    console.log(
      set.length === 0
        ? 'The live platform limits were set meanwhile; nothing changed.'
        : `Set the live platform ${set.join(' and ')} limit. Restart pnpm dev.`,
    );
  } finally {
    await close();
  }
}

main().catch((error) => {
  console.error(`dev activate-live: ${error.message}`);
  process.exitCode = 1;
});
