import { createDatabase, readDatabaseConfig } from '@offscreen/db';
import { createBillingParts, createStripeClient } from '../billing.module.js';
import { findRepairConfig } from '../configuration/billing-config.rules.js';
import { errorCode } from '../stripe/stripe-error.rules.js';

/** `pnpm --filter @offscreen/billing reconcile`: one bounded sweep, then exit (BIL-25, BIL-123, BIL-124). */
async function main(): Promise<number> {
  const config = findRepairConfig(process.env);
  if (config === undefined) {
    console.error('billing is not configured');
    return 1;
  }
  const database = createDatabase(
    readDatabaseConfig(process.env, 'billing-reconcile'),
    () => undefined,
  );
  try {
    const { membership } = createBillingParts({
      db: database.db,
      stripe: createStripeClient(config),
      config,
      logger: undefined,
    });
    // A line for each report, so that a run stopped from outside has said what it did (BIL-165).
    const { listing, failures } = await membership.reconcileBilling((soFar) => {
      console.log(JSON.stringify(soFar));
    });
    return listing === 'cut_off' || Object.keys(failures).length > 0 ? 1 : 0;
  } catch (error) {
    console.error(`reconcile failed: ${errorCode(error)}`);
    return 1;
  } finally {
    await database.close();
  }
}

main().then(
  (code) => {
    process.exitCode = code;
  },
  () => {
    process.exitCode = 1;
  },
);
