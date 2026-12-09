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

const payerKey = (userId) => `acct-user-${userId}`;

const ID_KEYS = [
  'laneId',
  'accountId',
  'configureLaneCommandId',
  'platformPolicyCommandId',
  'controlAccountCommandId',
  'accountPolicyCommandId',
];

const platformPolicyCommand = ({ laneId, platformPolicyCommandId }) => ({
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
});

/** The payer's live allowance starts at zero. */
const accountPolicyCommand = ({
  laneId,
  accountId,
  accountPolicyCommandId,
}) => ({
  kind: 'publish_policy',
  commandId: accountPolicyCommandId,
  laneId,
  scopeKind: 'account',
  scopeKey: accountId,
  expectedRevision: '0',
  rules: [LIFETIME('sponsored-lifetime', '0')],
});

const createPayerCommands = (ids, userId) => [
  {
    kind: 'create_account',
    commandId: ids.accountId,
    accountKey: ids.accountKey,
    ownerUserId: userId,
    laneId: ids.laneId,
  },
  {
    kind: 'control_account',
    commandId: ids.controlAccountCommandId,
    accountId: ids.accountId,
    laneId: ids.laneId,
    expectedRevision: '1',
    enabled: true,
  },
];

/**
 * The first bootstrap's commands, in their historical order: a disabled live lane with its
 * platform policy, then the user's payer (created unless `reusesAccount`) and its zero
 * allowance. A receipt replays exactly these.
 */
export function buildLiveBootstrapCommands({
  route,
  priceDigest,
  userId,
  reusesAccount,
  ...ids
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
      commandId: ids.laneId,
      issuer,
      billingNamespace,
      transport: 'live',
    },
    {
      kind: 'configure_lane',
      commandId: ids.configureLaneCommandId,
      laneId: ids.laneId,
      expectedRevision: '1',
      routeApprovals: [approval],
      disable: true,
    },
    platformPolicyCommand(ids),
    ...(reusesAccount ? [] : createPayerCommands(ids, userId)),
    accountPolicyCommand(ids),
  ];
}

/** Reads the live lane, the user's payer and the policies the lane already has. */
export async function readLiveSetupState(client, userId) {
  const lanes = await client.query(
    `SELECT id::text, transport::text, issuer, billing_namespace, route_approvals
     FROM usage_lane WHERE transport IN ('live', 'scripted')`,
  );
  for (const transport of ['live', 'scripted']) {
    if (lanes.rows.filter((lane) => lane.transport === transport).length > 1) {
      throw new Error(`multiple ${transport} Usage lanes refuse bootstrap`);
    }
  }
  const unresolved = await client.query(
    `SELECT 1 FROM usage_attempt a JOIN usage_lane l ON l.id = a.lane_id
     WHERE l.transport = 'live' AND a.state IN ('dispatch_committed', 'uncertain') LIMIT 1`,
  );
  if (unresolved.rowCount > 0) {
    throw new Error('unresolved live Usage custody refuses bootstrap');
  }
  const payers = await client.query(
    'SELECT id::text, enabled FROM usage_account WHERE owner_user_id = $1',
    [userId],
  );
  if (payers.rowCount > 1) {
    throw new Error('multiple Usage accounts for that user refuse bootstrap');
  }
  const lane = lanes.rows.find(({ transport }) => transport === 'live');
  const policies = lane
    ? await client.query(
        `SELECT DISTINCT scope_kind, scope_key FROM usage_policy_revision WHERE lane_id = $1`,
        [lane.id],
      )
    : { rows: [] };
  return {
    lane,
    payer: payers.rows[0],
    hasPolicy: (kind, key) =>
      policies.rows.some((p) => p.scope_kind === kind && p.scope_key === key),
  };
}

function assertLaneMatchesRoute(lane, route, priceDigest) {
  const { routeId, routeVersion, providerId, modelId } = route;
  const expected = { routeId, routeVersion, providerId, modelId, priceDigest };
  const [stored, ...extra] = lane.route_approvals;
  const same =
    extra.length === 0 &&
    Object.keys(stored ?? {}).length === 5 &&
    Object.entries(expected).every(([k, v]) => stored[k] === v);
  if (
    lane.issuer !== route.issuer ||
    lane.billing_namespace !== route.billingNamespace ||
    !same
  ) {
    throw new Error(
      'the existing live lane does not match the configured route',
    );
  }
}

/**
 * Decides the protected commands for one user, from what the database already holds:
 * - a receipt for this user replays its bootstrap exactly;
 * - with no live lane, the first bootstrap runs (lane, platform policy, payer);
 * - with a live lane, only what is missing for this user is added: the lane's platform
 *   policy, a payer when the user has none, and the payer's zero live allowance.
 * An existing payer is reused; a disabled one is never enabled here. Existing policies are
 * never replaced. `initializesLane` tells the caller to keep a receipt.
 */
export function planLiveProvisioning({
  state,
  receipt,
  email,
  userId,
  route,
  priceDigest,
  newId,
}) {
  const { lane, payer } = state;
  const own = receipt?.email === email ? receipt : undefined;
  if (receipt && !own && !lane) {
    throw new Error('bootstrap receipt is for a different user');
  }
  if (own) {
    return replayReceipt(own, { lane, payer, route, priceDigest, userId });
  }
  if (payer && !payer.enabled) {
    throw new Error(
      'the Usage account for that user is disabled; enable it deliberately first',
    );
  }
  const ids = Object.fromEntries(ID_KEYS.map((key) => [key, newId()]));
  // One key per user: two enrollments racing for the same user cannot both create a payer.
  ids.accountKey = payerKey(userId);
  if (payer) ids.accountId = payer.id;
  if (!lane) {
    return {
      ids,
      reusesAccount: Boolean(payer),
      initializesLane: true,
      commands: buildLiveBootstrapCommands({
        ...ids,
        route,
        priceDigest,
        userId,
        reusesAccount: Boolean(payer),
      }),
    };
  }
  assertLaneMatchesRoute(lane, route, priceDigest);
  ids.laneId = lane.id;
  return {
    ids,
    reusesAccount: Boolean(payer),
    initializesLane: false,
    commands: [
      ...(state.hasPolicy('platform', 'platform')
        ? []
        : [platformPolicyCommand(ids)]),
      ...(payer ? [] : createPayerCommands(ids, userId)),
      ...(payer && state.hasPolicy('account', payer.id)
        ? []
        : [accountPolicyCommand(ids)]),
    ],
  };
}

/**
 * The original approved commands of this user's receipt, so an interrupted bootstrap can
 * finish. Replaying a committed command is a no-op and an uncommitted one is the one that
 * was approved, so a disabled payer or a half-built lane of this receipt is expected here.
 * Anything else (another lane, another payer) is refused.
 */
function replayReceipt(receipt, { lane, payer, route, priceDigest, userId }) {
  if (lane && lane.id !== receipt.laneId) {
    throw new Error('the live lane is not the one in the bootstrap receipt');
  }
  const reusesAccount = receipt.reusesAccount === true;
  if (payer && payer.id !== receipt.accountId) {
    throw new Error(
      'the Usage account is not the one in the bootstrap receipt',
    );
  }
  if (payer && reusesAccount && !payer.enabled) {
    throw new Error(
      'the Usage account for that user is disabled; enable it deliberately first',
    );
  }
  const ids = Object.fromEntries(ID_KEYS.map((key) => [key, receipt[key]]));
  // Receipts written before the per-user key named the account after its id.
  ids.accountKey = receipt.accountKey ?? `acct-${receipt.accountId}`;
  return {
    ids,
    reusesAccount,
    initializesLane: false,
    commands: buildLiveBootstrapCommands({
      ...ids,
      route,
      priceDigest,
      userId,
      reusesAccount,
    }),
  };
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
