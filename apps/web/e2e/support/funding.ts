// Test-only Usage funding through the local operator's actions, as the provisioning scripts
// do: scripted platform limits once per stack database, and a fresh account with a
// scripted allowance for each signed-in test user. Scripted mode only; live is never set.
import {
  fundScriptedAccount,
  provisionScripted,
  type OperatorDatabase,
  type UsageAdministration,
} from '@offscreen/infra-development/usage-operator';
import { loadFrom, openDatabase } from './workspace';

export interface FundingState {
  readonly migratorUrl: string;
}

async function withUsage<T>(
  migratorUrl: string,
  body: (usage: UsageAdministration, db: OperatorDatabase) => Promise<T>,
): Promise<T> {
  // The administration entry is restricted to Admin (no export): the built module is loaded by path.
  const { createAdministrationServices } = await loadFrom<{
    createAdministrationServices: () => UsageAdministration;
  }>('packages/commerce/usage', './dist/src/public/administration.index.js', [
    'createAdministrationServices',
  ]);
  const usage = createAdministrationServices();
  const database = await openDatabase(migratorUrl);
  try {
    return await body(usage, database.db);
  } finally {
    await database.close();
  }
}

/** The stack database's scripted platform limits. */
export async function provisionScriptedLimits(
  migratorUrl: string,
): Promise<void> {
  await withUsage(migratorUrl, provisionScripted);
}

/** Gives a signed-in test user an account with a scripted allowance, ample unless given; returns its id. */
export function fundUser(
  state: FundingState,
  userId: string,
  amountMicrousd?: bigint,
): Promise<string> {
  return withUsage(state.migratorUrl, (usage, db) =>
    fundScriptedAccount(usage, db, userId, amountMicrousd),
  );
}
