import { createDatabase, readDatabaseConfig } from '@offscreen/db';
import { createBillingParts, createStripeClient } from '../billing.module.js';
import { findBillingConfig } from '../configuration/billing-config.rules.js';
import { errorCode } from '../stripe/stripe-error.rules.js';

/** `pnpm --filter @offscreen/billing reconcile`: one bounded sweep, then exit (BIL-25, BIL-123, BIL-124). */
async function main(): Promise<number> {
  const config = findBillingConfig(process.env);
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
    const report = await membership.reconcileBilling();
    console.log(JSON.stringify(report));
    return Object.values(report).some(({ failures }) => failures.length > 0)
      ? 1
      : 0;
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
