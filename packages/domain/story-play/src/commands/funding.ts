import { sql } from 'drizzle-orm';
import {
  checkCombinedAffordability,
  discoverMonetaryPolicy,
  openOperation,
  type FinanceLock,
  type RuleProposal,
} from '@offscreen/usage/composition';
import type { Tx } from '@offscreen/db';
import type { LivePermissionBinding } from '../execution/local-live-funding.js';
import type { WriterPurpose } from '../writing/policy.js';
import {
  buildAdmission,
  findUsageLane,
  storyPlayTrustedContext,
  type StoryPlayAuthorityDeps,
} from '../writing/usage.js';
import { refuse } from './refusals.js';

const ATTEMPT_DEADLINE_HOURS = 24;

/** The transaction's `now()` plus the deadline, so it equals `started_at` plus 24 hours. */
async function attemptDeadline(tx: Tx): Promise<string> {
  const { rows } = await tx.execute<{ deadlineMs: string }>(
    sql`select floor(extract(epoch from now() + make_interval(hours => ${ATTEMPT_DEADLINE_HOURS}::int)) * 1000)::bigint::text as "deadlineMs"`,
  );
  const [row] = rows;
  if (!row) throw new Error('the database clock returned no row');
  return new Date(Number(row.deadlineMs)).toISOString();
}

/** Only exhausted headroom is the player's allowance; the rest is funding configuration. */
export const fundingRefusalCode = (reason: string): string =>
  reason === 'rule_headroom' ? 'insufficient_allowance' : reason;

/**
 * Step 6: affordability of `affordable` (one or two phases), then the whole-task envelope of
 * this attempt. No physical reservation. Refusals throw `AdmissionRefused`.
 */
export async function openAttemptOperation(
  tx: Tx,
  fin: FinanceLock,
  deps: StoryPlayAuthorityDeps,
  input: {
    readonly purpose: WriterPurpose;
    readonly affordable: readonly WriterPurpose[];
    readonly attemptId: string;
    readonly actorId: string;
    /** From `lockActorAndPayer`. */
    readonly accountId: string;
    readonly storyId: string;
    readonly livePermission?: LivePermissionBinding | undefined;
  },
): Promise<string> {
  const { accountId, storyId } = input;
  const lane = await findUsageLane(tx, deps.policy[input.purpose]);
  if (lane.status === 'denied') return refuse(lane.reason);
  const sponsoredLane = deps.liveAuthority?.authorization.sponsorship.laneId;
  if (sponsoredLane !== undefined && lane.laneId !== sponsoredLane) {
    return refuse('live_sponsorship_mismatch');
  }
  const money = await discoverMonetaryPolicy(tx, fin, { accountId, storyId });
  if (money.status === 'denied')
    return refuse(fundingRefusalCode(money.reason));
  const { scopeRevisions } = money;
  const proposals: RuleProposal[] = input.affordable.map((purpose) => {
    const { routeId, providerId, modelId, capMicrousd } = deps.policy[purpose];
    return {
      capability: 'play',
      routeId,
      providerId,
      modelId,
      purpose,
      capMicrousd: BigInt(capMicrousd),
    };
  });
  const affordability = await checkCombinedAffordability(
    tx,
    fin,
    { accountId, storyId, scopeRevisions },
    proposals,
  );
  if (affordability.status === 'denied')
    return refuse(fundingRefusalCode(affordability.reason));
  const opened = await openOperation(
    tx,
    fin,
    storyPlayTrustedContext(deps, fin),
    buildAdmission({
      purpose: input.purpose,
      attemptId: input.attemptId,
      accountId,
      laneId: lane.laneId,
      actorId: input.actorId,
      storyId,
      scopeRevisions,
      expiresAt: await attemptDeadline(tx),
      policy: deps.policy,
      livePermission: input.livePermission,
      liveAuthority: deps.liveAuthority,
    }),
  );
  if (opened.status === 'denied')
    return refuse(fundingRefusalCode(opened.reason));
  // The attempt id is new, so no operation can already exist for it.
  if (opened.status !== 'opened')
    throw new Error(`unexpected operation outcome: ${opened.status}`);
  return opened.operationId;
}
