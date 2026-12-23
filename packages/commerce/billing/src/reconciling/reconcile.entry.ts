import { createDatabase, readDatabaseConfig } from '@offscreen/db';
import { createBillingParts } from '../billing.module.js';
import { readBillingConfig } from '../configuration/billing-config.rules.js';
import { errorCode } from '../stripe/stripe-error.rules.js';
import { createStripeClient } from '../stripe/stripe-sdk.module.js';

/** `pnpm --filter @offscreen/billing reconcile`: one bounded sweep, then exit (BIL-25). */
async function main(): Promise<number> {
  const config = readBillingConfig(process.env);
  if (!config) {
    console.error('billing is not configured');
    return 1;
  }
  const database = createDatabase(
    readDatabaseConfig(process.env, 'billing-reconcile'),
    () => undefined,
  );
  try {
    const { reconciliation } = createBillingParts({
      db: database.db,
      stripe: createStripeClient(config),
      config,
    });
    console.log(JSON.stringify(await reconciliation.reconcileBilling()));
    return 0;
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
