// Live (real payer, zero allowance) funding through Usage operator commands for
// `pnpm dev:play provision-live`. Uses a pre-approved manifest; never reuses synthetic helpers.
import { createHash } from 'node:crypto';

const PLATFORM_LIFETIME_MICROUSD = '1000000';
const LIFETIME = (key, limitMicrousd) => ({
  key,
  limitMicrousd,
  window: { kind: 'lifetime' },
});

export const LIVE_OPERATOR_ID = 'operator-live-bootstrap';
export const LIVE_OPERATOR_REASON = 'local live bootstrap';
export const LIVE_ACTIVATE_OPERATOR_ID = 'operator-live-activate';
export const LIVE_ACTIVATE_REASON = 'local live lane activation';

/** Protected `resume_lane` for an already provisioned live lane. */
export function buildResumeLaneCommand({
  commandId,
  laneId,
  expectedRevision,
}) {
  return {
    kind: 'resume_lane',
    commandId,
    laneId,
    expectedRevision: String(expectedRevision),
    transport: 'live',
  };
}

export function evidenceDigest(commandId, kind) {
  return createHash('sha256').update(`${commandId}:${kind}`).digest('hex');
}

/** Build the ordered protected commands for one disabled live lane and one sponsored payer. */
export function buildLiveBootstrapCommands({
  laneId,
  accountId,
  configureLaneCommandId,
  platformPolicyCommandId,
  controlAccountCommandId,
  accountPolicyCommandId,
  route,
  priceDigest,
  userId,
}) {
  const {
    routeId,
    routeVersion,
    providerId,
    modelId,
    issuer,
    billingNamespace,
  } = route;
  const approval = { routeId, routeVersion, providerId, modelId, priceDigest };
  return [
    {
      kind: 'create_lane',
      commandId: laneId,
      issuer,
      billingNamespace,
      transport: 'live',
    },
    {
      kind: 'configure_lane',
      commandId: configureLaneCommandId,
      laneId,
      expectedRevision: '1',
      routeApprovals: [approval],
      disable: true,
    },
    {
      kind: 'publish_policy',
      commandId: platformPolicyCommandId,
      laneId,
      scopeKind: 'platform',
      scopeKey: 'platform',
      expectedRevision: '0',
      rules: [
        LIFETIME('p-life', PLATFORM_LIFETIME_MICROUSD),
        {
          key: 'p-day',
          limitMicrousd: PLATFORM_LIFETIME_MICROUSD,
          window: { kind: 'local_day', zone: 'Europe/Vilnius' },
        },
      ],
    },
    {
      kind: 'create_account',
      commandId: accountId,
      accountKey: `acct-${accountId}`,
      ownerUserId: userId,
      laneId,
    },
    {
      kind: 'control_account',
      commandId: controlAccountCommandId,
      accountId,
      laneId,
      expectedRevision: '1',
      enabled: true,
    },
    {
      kind: 'publish_policy',
      commandId: accountPolicyCommandId,
      laneId,
      scopeKind: 'account',
      scopeKey: accountId,
      expectedRevision: '0',
      rules: [LIFETIME('sponsored-lifetime', '0')],
    },
  ];
}

export function manifestDigest({ target, routeDigest, commandDigests }) {
  const body = {
    version: 1,
    target,
    routeDigest,
    commandDigests,
  };
  return createHash('sha256').update(JSON.stringify(body)).digest('hex');
}

/** Authorize only digests from an explicitly approved manifest. */
export function manifestOperatorAuthority(allowedDigests) {
  const allowed = new Set(allowedDigests);
  return {
    authorize: async (_tx, request) =>
      allowed.has(request.commandDigest) ? { ok: true } : { ok: false },
  };
}

export async function runManifest(execute, stampedCommands) {
  const results = [];
  for (const command of stampedCommands) {
    const result = await execute(command);
    if (result.status !== 'applied' && result.status !== 'sameCommand') {
      throw new Error(`usage ${String(command.kind)}: ${result.status}`);
    }
    results.push({ commandId: command.commandId, kind: command.kind, result });
  }
  return results;
}

/**
 * Refuses a conflicting or unresolved live custody state. A scripted lane beside the live
 * one, other users' payers and scripted expense are all normal.
 */
export async function assertCustodyReady(client, userId) {
  const lanes = await client.query(
    'SELECT transport::text, count(*)::int AS count FROM usage_lane GROUP BY transport',
  );
  for (const { transport, count } of lanes.rows) {
    if (!['live', 'scripted'].includes(transport) || count > 1) {
      throw new Error(`multiple ${transport} Usage lanes refuse bootstrap`);
    }
  }
  const accounts = await client.query(
    'SELECT id FROM usage_account WHERE owner_user_id = $1',
    [userId],
  );
  if (accounts.rowCount > 1) {
    throw new Error('multiple Usage accounts for that user refuse bootstrap');
  }
  const hasLive = lanes.rows.some(({ transport }) => transport === 'live');
  if (accounts.rowCount === 1 && !hasLive) {
    throw new Error('incompatible Usage account without a live lane');
  }
  const unresolved = await client.query(
    `SELECT 1 FROM usage_attempt a JOIN usage_lane l ON l.id = a.lane_id
     WHERE l.transport = 'live' AND a.state IN ('dispatch_committed', 'uncertain') LIMIT 1`,
  );
  if (unresolved.rowCount > 0) {
    throw new Error('unresolved live Usage custody refuses bootstrap');
  }
}
