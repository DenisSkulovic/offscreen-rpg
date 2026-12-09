// Scripted gameplay lane provisioning through Usage operator commands. Test helpers may still
// create sponsored accounts; ordinary development uses database-backed payer authority.
import { createHash, randomUUID } from 'node:crypto';

const operatorCommand = (execute, operatorId, reason) => async (command) => {
  const result = await execute({
    operatorId,
    reason,
    evidenceDigest: createHash('sha256').update(randomUUID()).digest('hex'),
    ...command,
  });
  if (result.status !== 'applied')
    throw new Error(`usage ${String(command.kind)}: ${result.status}`);
  return result;
};

const lifetime = (key, limitMicrousd) => ({
  key,
  limitMicrousd,
  window: { kind: 'lifetime' },
});

/** @deprecated test-only account bootstrap; ordinary launch uses provision-live. */
export async function createLane(
  { execute, operatorId, reason },
  route,
  laneId,
) {
  const run = operatorCommand(execute, operatorId, reason);
  const { routeId, routeVersion, providerId, modelId } = route;
  await run({
    kind: 'create_lane',
    commandId: laneId,
    issuer: route.issuer,
    billingNamespace: route.billingNamespace,
    transport: 'scripted',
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
    transport: 'scripted',
  });
}

/**
 * Creates or reuses one `synthetic_only` scripted lane for built-in development play.
 * Conflicting or held lanes are reported; live lane state is never modified.
 */
export async function ensureScriptedGameplayLane(
  { execute, operatorId, reason, query },
  route,
) {
  const run = operatorCommand(execute, operatorId, reason);
  const { issuer, billingNamespace, routeId, routeVersion, providerId, modelId } =
    route;
  const approval = {
    routeId,
    routeVersion,
    providerId,
    modelId,
  };
  const lanes = await query(
    `SELECT id::text, issuer, billing_namespace, mode::text, route_approvals
     FROM usage_lane WHERE transport = 'scripted'`,
  );
  if (lanes.rowCount > 1) {
    throw new Error('multiple scripted lanes are present; resolve manually');
  }
  if (lanes.rowCount === 1) {
    const row = lanes.rows[0];
    if (row.mode === 'disabled') {
      throw new Error(
        'scripted lane is disabled; resume or replace it explicitly before play',
      );
    }
    if (row.mode !== 'synthetic_only') {
      throw new Error(`scripted lane mode is ${row.mode}, not synthetic_only`);
    }
    if (row.issuer !== issuer || row.billing_namespace !== billingNamespace) {
      throw new Error('scripted lane issuer or billing namespace does not match');
    }
    const approvals = JSON.stringify(row.route_approvals);
    const expected = JSON.stringify([approval]);
    if (approvals !== expected) {
      throw new Error('scripted lane route approval does not match');
    }
    return { laneId: row.id, created: false };
  }
  const laneId = randomUUID();
  await run({
    kind: 'create_lane',
    commandId: laneId,
    issuer,
    billingNamespace,
    transport: 'scripted',
  });
  await run({
    kind: 'configure_lane',
    commandId: randomUUID(),
    laneId,
    expectedRevision: '1',
    routeApprovals: [approval],
    disable: false,
  });
  const platform = await query(
    `SELECT revision::text FROM usage_policy_revision
     WHERE scope_kind = 'platform' AND scope_key = 'platform'
     ORDER BY revision DESC LIMIT 1`,
  );
  if (platform.rowCount === 0) {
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
  }
  const laneRevision = (
    await query(`SELECT revision::text FROM usage_lane WHERE id = $1::uuid`, [
      laneId,
    ])
  ).rows[0].revision;
  await run({
    kind: 'resume_lane',
    commandId: randomUUID(),
    laneId,
    expectedRevision: laneRevision,
    transport: 'scripted',
  });
  return { laneId, created: true };
}

/** An enabled payer with a sponsored lifetime allowance for one signed-up user. */
export async function createSponsoredAccount(
  { execute, operatorId, reason },
  { accountId, userId, laneId },
) {
  const run = operatorCommand(execute, operatorId, reason);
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
}