// Test-only funding provisioning through the protected Usage operator commands, as
// `story-play/test/integration/launch-admission.harness.ts` does: one scripted lane per stack
// database, and a fresh sponsored payer for each signed-in test user.
import { randomUUID } from 'node:crypto';
import {
  createSponsoredAccount,
  ensureScriptedGameplayLane,
  type FundingOperator,
  type ScriptedRoute,
} from '../../../../infra/development/synthetic-funding.mjs';
import { loadFrom, openDatabase } from './workspace';

export type FundingRoute = ScriptedRoute;

export interface FundingState {
  readonly migratorUrl: string;
  readonly laneId: string;
}

async function operator<T>(
  migratorUrl: string,
  body: (operator: FundingOperator) => Promise<T>,
): Promise<T> {
  // Operator commands are private to Usage (no export): the built module is loaded by path.
  const { executeAdminCommand } = loadFrom<{
    executeAdminCommand(
      db: unknown,
      authority: { authorize(): Promise<{ ok: true }> },
      command: Record<string, unknown>,
    ): Promise<{ status: string }>;
  }>('packages/commerce/usage', './dist/src/admin.js');
  const { Client } = loadFrom<{
    Client: new (config: { connectionString: string }) => {
      connect(): Promise<void>;
      end(): Promise<void>;
      query: FundingOperator['query'];
    };
  }>('packages/commerce/usage', 'pg');
  const database = openDatabase(migratorUrl);
  const client = new Client({ connectionString: migratorUrl });
  await client.connect();
  try {
    return await body({
      operatorId: 'operator-e2e',
      reason: 'e2e fixture',
      execute: (command) =>
        executeAdminCommand(
          database.db,
          { authorize: async () => ({ ok: true }) },
          command,
        ),
      query: (text, params) => client.query(text, params),
    });
  } finally {
    await client.end();
    await database.close();
  }
}

/** The stack's one scripted lane; returns its id. */
export async function createFundingLane(
  migratorUrl: string,
  route: FundingRoute,
): Promise<string> {
  const { laneId } = await operator(migratorUrl, (run) =>
    ensureScriptedGameplayLane(run, route),
  );
  return laneId;
}

/** Gives a signed-in test user an enabled payer with a sponsored lifetime allowance. */
export async function fundUser(
  state: FundingState,
  userId: string,
): Promise<string> {
  const accountId = randomUUID();
  const { laneId } = state;
  await operator(state.migratorUrl, (run) =>
    createSponsoredAccount(run, { accountId, userId, laneId }),
  );
  return accountId;
}
