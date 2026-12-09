import { randomUUID } from 'node:crypto';
import { and, eq } from 'drizzle-orm';
import { admitSponsoredFunding } from '@offscreen/entitlements';
import { AuthorityDenied, requireCurrentParticipant } from '@offscreen/stories';
import {
  discoverMonetaryPolicy,
  lockActorAndPayer,
  type Admission,
  type FinanceLock,
  type ScopeRevision,
  type TrustedContext,
} from '@offscreen/usage/composition';
import { usageLane } from '@offscreen/usage/db';
import type { Tx } from '@offscreen/db';
import {
  effectiveLiveCaps,
  type LivePermissionBinding,
  type LocalLiveAuthority,
} from '../execution/local-live-funding.js';
import { canonicalIntentJson, sha256Hex } from '../commands/intent.js';
import { WRITER_PURPOSES, type WriterPurpose } from './policy.js';
import type {
  WriterAdmissionPolicy,
  WriterPurposePolicy,
} from './route-policy.js';

/*
 * The only place Story Play builds Usage admission inputs. Every function runs inside
 * the caller's finance transaction.
 */

const TASK_NAMESPACE = 'story-play';
const CAPABILITY = 'play';

export type LaneResult =
  | { readonly status: 'found'; readonly laneId: string }
  | { readonly status: 'denied'; readonly reason: 'lane_missing' };

/** The lane of the configured route; Usage re-checks that it is eligible. */
export async function findUsageLane(
  tx: Tx,
  route: Pick<WriterPurposePolicy, 'issuer' | 'billingNamespace'>,
): Promise<LaneResult> {
  const [lane] = await tx
    .select({ id: usageLane.id })
    .from(usageLane)
    .where(
      and(
        eq(usageLane.issuer, route.issuer),
        eq(usageLane.billingNamespace, route.billingNamespace),
      ),
    );
  return lane
    ? { status: 'found', laneId: lane.id }
    : { status: 'denied', reason: 'lane_missing' };
}

export interface BuildAdmissionInput {
  readonly purpose: WriterPurpose;
  readonly attemptId: string;
  /** From `lockActorAndPayer`. */
  readonly accountId: string;
  /** From `findUsageLane`. */
  readonly laneId: string;
  readonly actorId: string;
  readonly storyId: string;
  /** From `discoverMonetaryPolicy`; the order is part of the admission digest. */
  readonly scopeRevisions: readonly ScopeRevision[];
  /** The attempt deadline. */
  readonly expiresAt: string;
  readonly policy: WriterAdmissionPolicy;
  readonly livePermission?: LivePermissionBinding | undefined;
  readonly liveAuthority?: LocalLiveAuthority | undefined;
}

/** Mints the invocation id, so call it once per attempt. */
export function buildAdmission(input: BuildAdmissionInput): Admission {
  const policy = input.policy[input.purpose];
  if (input.livePermission !== undefined && input.liveAuthority === undefined) {
    throw new Error(
      'live admission requires authority when a mission permission is bound',
    );
  }
  const resolved =
    input.livePermission === undefined
      ? {
          capMicrousd: policy.capMicrousd,
          maxPhysicalDispatches: policy.maxPhysicalDispatches,
        }
      : effectiveLiveCaps(input.liveAuthority!, input.policy, input.purpose);
  const admission: Admission = {
    version: 1,
    taskNamespace: TASK_NAMESPACE,
    taskId: input.attemptId,
    accountId: input.accountId,
    laneId: input.laneId,
    actorId: input.actorId,
    beneficiaryUserId: input.actorId,
    purpose: input.purpose,
    storyId: input.storyId,
    capability: CAPABILITY,
    routeId: policy.routeId,
    routeVersion: policy.routeVersion,
    providerId: policy.providerId,
    modelId: policy.modelId,
    priceDigest: policy.priceDigest,
    scopeRevisions: [...input.scopeRevisions],
    executionInvocationId: randomUUID(),
    capMicrousd: resolved.capMicrousd,
    maxPhysicalDispatches: resolved.maxPhysicalDispatches,
    expiresAt: input.expiresAt,
    ...(input.livePermission === undefined
      ? {}
      : {
          livePermissionId: input.livePermission.livePermissionId,
          livePermissionDigest: input.livePermission.livePermissionDigest,
          liveMissionKey: input.livePermission.liveMissionKey,
        }),
  };
  return admission;
}

export interface CurrentFunding {
  readonly fundingMode: Parameters<
    typeof admitSponsoredFunding
  >[0]['effective']['fundingMode'];
  /** Latest instant at which this funding policy is still valid. */
  readonly validUntil: string;
}

/** The current Entitlements funding policy, read inside the finance transaction. */
export type FundingPolicyProvider = (
  tx: Tx,
  facts: {
    readonly accountId: string;
    readonly actorId: string;
    readonly storyId: string;
  },
) => Promise<CurrentFunding | undefined>;

export interface StoryPlayAuthorityDeps {
  readonly policy: WriterAdmissionPolicy;
  /** Without a provider every admission is refused. */
  readonly funding?: FundingPolicyProvider | undefined;
  /** Legacy env mission spending permission for explicit mission caps only. */
  readonly liveAuthority?: LocalLiveAuthority | undefined;
}

const refused = (reason: string) => ({ ok: false, reason }) as const;

/**
 * Current authority for one finance transaction. The composer already holds the actor,
 * payer and participant anchors; the reads here take no other lock. The answer is built
 * from what was read and configured, so Usage compares the admission with it.
 */
export function storyPlayTrustedContext(
  deps: StoryPlayAuthorityDeps,
  fin: FinanceLock,
): TrustedContext {
  return {
    async checkCurrentAdmission(tx, admission) {
      if (!deps.funding) {
        return refused('authority_unavailable');
      }
      const purpose = WRITER_PURPOSES.find((p) => p === admission.purpose);
      if (!purpose) {
        return refused('purpose_unknown');
      }
      const { actorId, storyId } = admission;
      if (storyId === null) {
        return refused('participant_revoked');
      }

      // Lock order: actor and payer anchor first, then the story's authority.
      const payer = await lockActorAndPayer(tx, fin, actorId);
      if (payer.status === 'denied') {
        return refused(payer.reason);
      }
      const { accountId } = payer;
      if (admission.accountId !== accountId) {
        return refused('payer_changed');
      }

      // The beneficiary of a Story Play expense is the actor.
      if (admission.beneficiaryUserId !== actorId) {
        return refused('beneficiary_mismatch');
      }

      let memberId: string;
      try {
        ({ memberId } = await requireCurrentParticipant(tx, {
          storyId,
          userId: actorId,
          capability: CAPABILITY,
        }));
      } catch (error) {
        if (error instanceof AuthorityDenied) {
          return refused('participant_revoked');
        }
        throw error;
      }
      const money = await discoverMonetaryPolicy(tx, fin, {
        accountId,
        storyId,
      });
      if (money.status === 'denied') {
        return refused(money.reason);
      }

      const funding = await deps.funding(tx, { accountId, actorId, storyId });
      if (!funding) {
        return refused('authority_unavailable');
      }
      const sponsored = admitSponsoredFunding({
        effective: { fundingMode: funding.fundingMode },
        accountRules: money.accountRules,
      });
      if (sponsored.status === 'denied') {
        return refused(sponsored.reason);
      }

      const { routeId, routeVersion, providerId, modelId, priceDigest } =
        deps.policy[purpose];
      const route = { routeId, routeVersion, providerId, modelId };
      if (
        admission.routeId !== routeId ||
        admission.routeVersion !== routeVersion ||
        admission.providerId !== providerId ||
        admission.modelId !== modelId
      ) {
        return refused('route_changed');
      }
      if (admission.priceDigest !== priceDigest) {
        return refused('price_changed');
      }

      const scopeRevisions = money.scopeRevisions.map((r) => ({ ...r }));
      if (
        canonicalIntentJson(admission.scopeRevisions) !==
        canonicalIntentJson(scopeRevisions)
      ) {
        return refused('scope_revision_stale');
      }

      const routePhase = deps.policy[purpose];
      const transport = routePhase.transport;
      const permission = deps.liveAuthority?.authorization.spendingPermission;
      const liveAuthority = deps.liveAuthority;
      const association =
        admission.livePermissionId === undefined
          ? undefined
          : {
              livePermissionId: admission.livePermissionId,
              livePermissionDigest: admission.livePermissionDigest!,
              liveMissionKey: admission.liveMissionKey!,
            };
      if (transport === 'live') {
        if (permission !== undefined && liveAuthority !== undefined) {
          const { sponsorship } = liveAuthority.authorization;
          if (
            sponsorship.actorId !== actorId ||
            sponsorship.accountId !== accountId ||
            admission.laneId !== sponsorship.laneId ||
            admission.routeId !== sponsorship.routeId ||
            admission.routeVersion !== sponsorship.routeVersion ||
            admission.priceDigest !== sponsorship.priceDigest
          ) {
            return refused('live_sponsorship_mismatch');
          }
          if (
            association?.livePermissionId !== permission.permissionId ||
            association.livePermissionDigest !== liveAuthority.permissionDigest
          ) {
            return refused('live_permission_mismatch');
          }
          if (!liveAuthority.purposeAllowed(purpose)) {
            return refused('live_purpose_not_permitted');
          }
          const phaseCap = liveAuthority.phaseMaximum(purpose);
          if (phaseCap === undefined) {
            return refused('live_purpose_not_permitted');
          }
          if (BigInt(admission.capMicrousd) > BigInt(phaseCap.capMicrousd)) {
            return refused('live_cap_exceeded');
          }
          if (
            admission.maxPhysicalDispatches > phaseCap.maxPhysicalDispatches ||
            admission.maxPhysicalDispatches > routePhase.maxPhysicalDispatches
          ) {
            return refused('live_dispatch_cap_exceeded');
          }
          const permissionExpiry = Date.parse(permission.expiresAt);
          const sponsorshipExpiry = Date.parse(sponsorship.expiresAt);
          const operationExpiry = Date.parse(admission.expiresAt);
          if (
            permissionExpiry <= operationExpiry ||
            sponsorshipExpiry <= operationExpiry ||
            Number.isNaN(permissionExpiry) ||
            Number.isNaN(sponsorshipExpiry)
          ) {
            return refused('live_permission_expired');
          }
        } else {
          if (association !== undefined) {
            return refused('live_permission_mismatch');
          }
          if (BigInt(admission.capMicrousd) > BigInt(routePhase.capMicrousd)) {
            return refused('live_cap_exceeded');
          }
          if (
            admission.maxPhysicalDispatches > routePhase.maxPhysicalDispatches
          ) {
            return refused('live_dispatch_cap_exceeded');
          }
        }
      } else if (
        admission.livePermissionId !== undefined ||
        admission.livePermissionDigest !== undefined ||
        admission.liveMissionKey !== undefined
      ) {
        return refused('live_permission_forbidden');
      }

      let validUntil: string;
      if (transport !== 'live') {
        validUntil = funding.validUntil;
      } else if (permission === undefined || liveAuthority === undefined) {
        validUntil = admission.expiresAt;
      } else {
        const sponsorshipExpiry =
          liveAuthority.authorization.sponsorship.expiresAt;
        validUntil =
          Date.parse(permission.expiresAt) < Date.parse(sponsorshipExpiry)
            ? permission.expiresAt
            : sponsorshipExpiry;
      }

      const livePermissionAssociation =
        transport === 'live' && admission.livePermissionId !== undefined
          ? {
              livePermissionId: admission.livePermissionId,
              livePermissionDigest: admission.livePermissionDigest!,
              liveMissionKey: admission.liveMissionKey!,
            }
          : undefined;

      const facts = {
        transport,
        accountId,
        actorId,
        beneficiaryUserId: actorId,
        purpose,
        storyId,
        capability: CAPABILITY,
        ...route,
        priceDigest,
        scopeRevisions,
        validUntil,
        ...(livePermissionAssociation === undefined
          ? {}
          : { livePermissionAssociation }),
      };
      return {
        ok: true,
        current: {
          version: 1,
          ...facts,
          evidenceDigest: sha256Hex(
            canonicalIntentJson({
              ...facts,
              memberId,
              accountRevision: payer.revision.toString(),
              fundingMode: funding.fundingMode,
            }),
          ),
        },
      };
    },
  };
}
