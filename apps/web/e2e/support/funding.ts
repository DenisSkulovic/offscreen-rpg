// Test-only funding provisioning through the Usage operator commands, as
// `story-play/test/integration/launch-admission.harness.ts` does. The API and Worker name the preset
// account ids in STORY_SYNTHETIC_FUNDING_ACCOUNTS; one account is claimed per funded test user.
import { createHash, randomUUID } from 'node:crypto';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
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

type Command = Record<string, unknown>;

async function operator(
  migratorUrl: string,
  body: (run: (command: Command) => Promise<void>) => Promise<void>,
): Promise<void> {
  // Operator commands are private to Usage (no export): the built module is loaded by path.
  const { executeAdminCommand } = loadFrom<{
    executeAdminCommand(
      db: unknown,
      authority: { authorize(): Promise<{ ok: true }> },
      command: Command,
    ): Promise<{ status: string }>;
  }>('packages/commerce/usage', './dist/src/admin.js');
  const database = openDatabase(migratorUrl);
  try {
    await body(async (command) => {
      const result = await executeAdminCommand(
        database.db,
        { authorize: async () => ({ ok: true }) },
        {
          operatorId: 'operator-e2e',
          reason: 'e2e fixture',
          evidenceDigest: createHash('sha256')
            .update(randomUUID())
            .digest('hex'),
          ...command,
        },
      );
      if (result.status !== 'applied')
        throw new Error(`usage ${String(command.kind)}: ${result.status}`);
    });
  } finally {
    await database.close();
  }
}

const lifetime = (key: string, limitMicrousd: string) => ({
  key,
  limitMicrousd,
  window: { kind: 'lifetime' },
});

export async function createFundingLane(
  migratorUrl: string,
  route: FundingRoute,
  laneId: string,
): Promise<void> {
  const { routeId, routeVersion, providerId, modelId } = route;
  await operator(migratorUrl, async (run) => {
    await run({
      kind: 'create_lane',
      commandId: laneId,
      issuer: route.issuer,
      billingNamespace: route.billingNamespace,
    });
    await run({
      kind: 'configure_lane',
      commandId: randomUUID(),
      laneId,
      expectedRevision: '1',
      routeApprovals: [{ routeId, routeVersion, providerId, modelId }],
      disable: false,
    });
    await run({
      kind: 'publish_policy',
      commandId: randomUUID(),
      laneId,
      scopeKind: 'platform',
      scopeKey: 'platform',
      expectedRevision: '0',
      rules: [
        lifetime('p-life', '1000000000'),
        {
          key: 'p-day',
          limitMicrousd: '1000000000',
          window: { kind: 'local_day', zone: 'Europe/Vilnius' },
        },
      ],
    });
    await run({
      kind: 'resume_lane',
      commandId: randomUUID(),
      laneId,
      expectedRevision: '2',
    });
  });
}

function claim(state: FundingState): string {
  for (const accountId of state.accountIds) {
    try {
      writeFileSync(join(state.claimDir, `account-${accountId}`), '', {
        flag: 'wx',
      });
      return accountId;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error;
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
  await operator(state.migratorUrl, async (run) => {
    await run({
      kind: 'create_account',
      commandId: accountId,
      accountKey: `acct-${accountId}`,
      ownerUserId: userId,
      laneId,
    });
    await run({
      kind: 'control_account',
      commandId: randomUUID(),
      accountId,
      laneId,
      expectedRevision: '1',
      enabled: true,
    });
    await run({
      kind: 'publish_policy',
      commandId: randomUUID(),
      laneId,
      scopeKind: 'account',
      scopeKey: accountId,
      expectedRevision: '0',
      rules: [lifetime('sponsored-lifetime', '20000000')],
    });
  });
  return accountId;
}
