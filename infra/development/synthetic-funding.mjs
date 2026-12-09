// Scripted gameplay lane and sponsored test accounts through the protected Usage operator
// commands, for local development and the end-to-end stack.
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

// Simulated money: 1000 units for the platform and 20 for each payer, in micro-units.
const SCRIPTED_PLATFORM_RULES = [
  lifetime('p-life', '1000000000'),
  {
    key: 'p-day',
    limitMicrousd: '1000000000',
    window: { kind: 'local_day', zone: 'Europe/Vilnius' },
  },
];
const SCRIPTED_ACCOUNT_RULES = [lifetime('sponsored-lifetime', '20000000')];

/** Publishes the scope's first revision in this lane; an existing policy is never replaced. */
async function publishPolicyIfAbsent(
  run,
  query,
  laneId,
  scopeKind,
  scopeKey,
  rules,
) {
  const existing = await query(
    `SELECT 1 FROM usage_policy_revision
     WHERE lane_id = $1 AND scope_kind = $2 AND scope_key = $3 LIMIT 1`,
    [laneId, scopeKind, scopeKey],
  );
  if (existing.rowCount > 0) return;
  await run({
    kind: 'publish_policy',
    commandId: randomUUID(),
    laneId,
    scopeKind,
    scopeKey,
    expectedRevision: '0',
    rules,
  });
}

/**
 * The scripted lane's own simulated policy: the platform rules and, for every enabled
 * payer, the sponsored account rule. Live policy is a different lane's and is never read
 * or written here. Safe to repeat.
 */
export async function ensureScriptedPolicies(
  { execute, operatorId, reason, query },
  laneId,
) {
  const run = operatorCommand(execute, operatorId, reason);
  await publishPolicyIfAbsent(
    run,
    query,
    laneId,
    'platform',
    'platform',
    SCRIPTED_PLATFORM_RULES,
  );
  const payers = await query(
    'SELECT id::text FROM usage_account WHERE enabled ORDER BY id LIMIT 1000',
  );
  for (const { id } of payers.rows) {
    await publishPolicyIfAbsent(
      run,
      query,
      laneId,
      'account',
      id,
      SCRIPTED_ACCOUNT_RULES,
    );
  }
}

/**
 * Creates or reuses one `synthetic_only` scripted lane for built-in development play.
 * Conflicting or held lanes are reported; live lane state is never modified.
 */
export async function ensureScriptedGameplayLane(operator, route) {
  const { execute, operatorId, reason, query } = operator;
  const run = operatorCommand(execute, operatorId, reason);
  const {
    issuer,
    billingNamespace,
    routeId,
    routeVersion,
    providerId,
    modelId,
  } = route;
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
      throw new Error(
        'scripted lane issuer or billing namespace does not match',
      );
    }
    // jsonb does not keep key order, so compare the fields, not the text.
    const [stored, ...extra] = row.route_approvals;
    const same = Object.entries(approval).every(([k, v]) => stored?.[k] === v);
    if (extra.length > 0 || !same || Object.keys(stored).length !== 4) {
      throw new Error('scripted lane route approval does not match');
    }
    await ensureScriptedPolicies(operator, row.id);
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
  await ensureScriptedPolicies(operator, laneId);
  await run({
    kind: 'resume_lane',
    commandId: randomUUID(),
    laneId,
    expectedRevision: '2',
    transport: 'scripted',
  });
  return { laneId, created: true };
}

/** An enabled payer with a sponsored lifetime allowance for one signed-up user. */
export async function createSponsoredAccount(
  { execute, operatorId, reason, query },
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
  await publishPolicyIfAbsent(
    run,
    query,
    laneId,
    'account',
    accountId,
    SCRIPTED_ACCOUNT_RULES,
  );
}
