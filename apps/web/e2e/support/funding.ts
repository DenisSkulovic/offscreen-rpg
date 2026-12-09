// Test-only funding provisioning through the Usage operator commands, as
// `story-play/test/integration/launch-admission.harness.ts` does. The API and Worker name the preset
// account ids in STORY_SYNTHETIC_FUNDING_ACCOUNTS; one account is claimed per funded test user.
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  createLane,
  createSponsoredAccount,
  type FundingOperator,
} from '../../../../infra/development/synthetic-funding.mjs';
import { loadFrom, openDatabase } from './workspace';

export const ACCOUNT_COUNT = 32;

export interface FundingRoute {
  readonly issuer: string;
  readonly billingNamespace: string;
  readonly routeId: string;
  readonly routeVersion: string;
  readonly providerId: string;
  readonly modelId: string;
}

export interface FundingState {
  readonly migratorUrl: string;
  readonly laneId: string;
  readonly accountIds: readonly string[];
  readonly claimDir: string;
}

async function operator(
  migratorUrl: string,
  body: (operator: FundingOperator) => Promise<void>,
): Promise<void> {
  // Operator commands are private to Usage (no export): the built module is loaded by path.
  const { executeAdminCommand } = loadFrom<{
    executeAdminCommand(
      db: unknown,
      authority: { authorize(): Promise<{ ok: true }> },
      command: Record<string, unknown>,
    ): Promise<{ status: string }>;
  }>('packages/commerce/usage', './dist/src/admin.js');
  const database = openDatabase(migratorUrl);
  try {
    await body({
      operatorId: 'operator-e2e',
      reason: 'e2e fixture',
      execute: (command) =>
        executeAdminCommand(
          database.db,
          { authorize: async () => ({ ok: true }) },
          command,
        ),
    });
  } finally {
    await database.close();
  }
}

export async function createFundingLane(
  migratorUrl: string,
  route: FundingRoute,
  laneId: string,
): Promise<void> {
  await operator(migratorUrl, (run) => createLane(run, route, laneId));
}

function claim(state: FundingState): string {
  for (const accountId of state.accountIds) {
    try {
      writeFileSync(join(state.claimDir, `account-${accountId}`), '', {
        flag: 'wx',
      });
      return accountId;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'EEXIST') {
        throw error;
      }
    }
  }
  throw new Error('every preset funded account is claimed');
}

/** Gives a signed-in test user an enabled payer with a sponsored lifetime allowance. */
export async function fundUser(
  state: FundingState,
  userId: string,
): Promise<string> {
  const accountId = claim(state);
  const { laneId } = state;
  await operator(state.migratorUrl, (run) =>
    createSponsoredAccount(run, { accountId, userId, laneId }),
  );
  return accountId;
}
