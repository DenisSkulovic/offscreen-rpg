import { z } from 'zod';
import { offscreenDeploymentSchema } from '../deployment.js';
import { canonicalIntentJson, sha256Hex } from '../commands/intent.js';
import type { WriterPurpose } from '../writing/policy.js';
import {
  writerRouteConfigurationSchema,
  type WriterAdmissionPolicy,
  type WriterRouteConfiguration,
} from '../writing/route-policy.js';
import type { FundingPolicyProvider } from '../writing/usage.js';

/*
 * Local operator designation plus an optional single-use spending permission for
 * development live play. Read only from validated private configuration; never hot-reloaded.
 */

const digest = z.string().regex(/^[0-9a-f]{64}$/);
const instant = z.iso.datetime();
const microusd = z
  .string()
  .regex(/^(0|[1-9][0-9]{0,18})$/)
  .refine((value) => value !== '0');
const missionKind = z.enum(['diagnostic', 'begin', 'continuation']);

const phaseMaximumSchema = z.strictObject({
  capMicrousd: microusd,
  maxPhysicalDispatches: z.number().int().min(1).max(1000),
});

const spendingPermissionBase = {
  permissionId: z.uuid(),
  selectionDigest: digest,
  expiresAt: instant,
};

const spendingPermissionSchema = z.discriminatedUnion('missionKind', [
  z.strictObject({
    ...spendingPermissionBase,
    missionKind: z.literal('begin'),
    phaseMaxima: z.strictObject({
      initialization: phaseMaximumSchema,
      opening: phaseMaximumSchema,
    }),
  }),
  z.strictObject({
    ...spendingPermissionBase,
    missionKind: z.literal('continuation'),
    phaseMaxima: z.strictObject({
      continuation: phaseMaximumSchema,
    }),
  }),
  z.strictObject({
    ...spendingPermissionBase,
    missionKind: z.literal('diagnostic'),
    phaseMaxima: z.strictObject({
      continuation: phaseMaximumSchema,
    }),
  }),
]);

const sponsorshipSchema = z.strictObject({
  actorId: z.string().min(1).max(256),
  accountId: z.uuid(),
  laneId: z.uuid(),
  routeId: z.string().min(1).max(256),
  routeVersion: z.string().min(1).max(256),
  priceDigest: digest,
  expiresAt: instant,
});

export const storyLiveAuthorizationSchema = z.strictObject({
  sponsorship: sponsorshipSchema,
  spendingPermission: spendingPermissionSchema.optional(),
});
export type StoryLiveAuthorization = z.infer<typeof storyLiveAuthorizationSchema>;
export type LiveMissionKind = z.infer<typeof missionKind>;
export type LiveSpendingPermission = NonNullable<
  StoryLiveAuthorization['spendingPermission']
>;

export type LivePermissionBinding = {
  readonly livePermissionId: string;
  readonly livePermissionDigest: string;
  readonly liveMissionKey: string;
};

export interface LocalLiveAuthority {
  readonly authorization: StoryLiveAuthorization;
  readonly route: Extract<WriterRouteConfiguration, { transport: 'live' }>;
  /** Digest of sponsorship plus spending permission when a permission is present. */
  readonly permissionDigest: string | undefined;
  association(missionKey: string): LivePermissionBinding;
  selectionDigestMatches(digest: string): boolean;
  purposeAllowed(purpose: WriterPurpose): boolean;
  phaseMaximum(
    purpose: WriterPurpose,
  ): z.infer<typeof phaseMaximumSchema> | undefined;
}

const json = z.string().transform((text, context): unknown => {
  try {
    return JSON.parse(text);
  } catch {
    context.addIssue({ code: 'custom' });
    return z.NEVER;
  }
});

const envSchema = z
  .object({
    STORY_LIVE_AUTHORIZATION: z.string().optional(),
    STORY_SYNTHETIC_FUNDING: z.enum(['enabled']).optional(),
    OFFSCREEN_DEPLOYMENT: offscreenDeploymentSchema.optional(),
    MODELS_TRANSPORT: z.enum(['live', 'scripted']).optional(),
    WRITER_ROUTE: json.pipe(writerRouteConfigurationSchema).optional(),
  })
  .superRefine((env, context) => {
    const refuse = (name: string) =>
      context.addIssue({ code: 'custom', path: [name] });
    if (env.STORY_LIVE_AUTHORIZATION === undefined) {
      return;
    }
    if (env.STORY_SYNTHETIC_FUNDING !== undefined) {
      refuse('STORY_SYNTHETIC_FUNDING');
    }
    if (env.OFFSCREEN_DEPLOYMENT !== 'development-poc') {
      refuse('OFFSCREEN_DEPLOYMENT');
    }
    if (env.MODELS_TRANSPORT !== 'live') {
      refuse('MODELS_TRANSPORT');
    }
    if (env.WRITER_ROUTE?.transport !== 'live') {
      refuse('WRITER_ROUTE');
    }
  });

/** Canonical digest of validated sponsorship and optional spending permission. */
export function liveAuthorizationDigest(
  authorization: StoryLiveAuthorization,
): string {
  const payload =
    authorization.spendingPermission === undefined
      ? { sponsorship: authorization.sponsorship }
      : {
          sponsorship: authorization.sponsorship,
          spendingPermission: authorization.spendingPermission,
        };
  return sha256Hex(canonicalIntentJson(payload));
}

function buildAuthority(
  authorization: StoryLiveAuthorization,
  route: Extract<WriterRouteConfiguration, { transport: 'live' }>,
  policy: WriterAdmissionPolicy,
): LocalLiveAuthority {
  const { sponsorship, spendingPermission } = authorization;
  const permissionDigest =
    spendingPermission === undefined
      ? undefined
      : liveAuthorizationDigest(authorization);
  if (
    route.routeId !== sponsorship.routeId ||
    route.routeVersion !== sponsorship.routeVersion
  ) {
    throw new Error('Invalid live authorization: sponsorship route');
  }
  for (const purpose of ['initialization', 'opening', 'continuation'] as const) {
    const phase = policy[purpose];
    if (
      phase.routeId !== sponsorship.routeId ||
      phase.routeVersion !== sponsorship.routeVersion ||
      phase.priceDigest !== sponsorship.priceDigest
    ) {
      throw new Error('Invalid live authorization: sponsorship route digest');
    }
  }
  if (spendingPermission !== undefined) {
    const permissionExpires = Date.parse(spendingPermission.expiresAt);
    const sponsorshipExpires = Date.parse(sponsorship.expiresAt);
    if (
      Number.isNaN(permissionExpires) ||
      Number.isNaN(sponsorshipExpires) ||
      permissionExpires < sponsorshipExpires
    ) {
      throw new Error(
        'Invalid live authorization: permission expiry must not precede sponsorship',
      );
    }
  }

  return {
    authorization,
    route,
    permissionDigest,
    association(missionKey) {
      if (spendingPermission === undefined || permissionDigest === undefined) {
        throw new Error('Invalid live authorization: spending permission unset');
      }
      return {
        livePermissionId: spendingPermission.permissionId,
        livePermissionDigest: permissionDigest,
        liveMissionKey: missionKey,
      };
    },
    selectionDigestMatches(value) {
      return spendingPermission?.selectionDigest === value;
    },
    purposeAllowed(purpose) {
      if (spendingPermission === undefined) return false;
      switch (spendingPermission.missionKind) {
        case 'begin':
          return purpose === 'initialization' || purpose === 'opening';
        case 'continuation':
        case 'diagnostic':
          return purpose === 'continuation';
        default:
          return false;
      }
    },
    phaseMaximum(purpose) {
      if (spendingPermission === undefined) return undefined;
      const maxima = spendingPermission.phaseMaxima as Partial<
        Record<WriterPurpose, z.infer<typeof phaseMaximumSchema>>
      >;
      return maxima[purpose];
    },
  };
}

function sponsorshipFunding(
  sponsorship: StoryLiveAuthorization['sponsorship'],
): FundingPolicyProvider {
  return async (_tx, facts) =>
    facts.accountId === sponsorship.accountId &&
    facts.actorId === sponsorship.actorId
      ? {
          fundingMode: 'sponsored',
          validUntil: sponsorship.expiresAt,
        }
      : undefined;
}

/**
 * Parsed local live designation, or `undefined` when unset. Any incompatible setting throws,
 * naming variables only.
 */
export function readLocalLiveAuthority(
  env: Record<string, string | undefined>,
  policy: WriterAdmissionPolicy,
): { funding: FundingPolicyProvider; authority: LocalLiveAuthority } | undefined {
  const parsed = envSchema.safeParse({
    ...env,
    WRITER_ROUTE:
      env.WRITER_ROUTE === undefined ? undefined : env.WRITER_ROUTE,
  });
  if (!parsed.success) {
    const names = new Set(parsed.error.issues.map((issue) => issue.path[0]));
    throw new Error(`Invalid live authorization: ${[...names].join(', ')}`);
  }
  const { STORY_LIVE_AUTHORIZATION, WRITER_ROUTE } = parsed.data;
  if (STORY_LIVE_AUTHORIZATION === undefined) return undefined;
  const raw = json.safeParse(STORY_LIVE_AUTHORIZATION);
  if (!raw.success) {
    throw new Error('Invalid live authorization: STORY_LIVE_AUTHORIZATION');
  }
  const authorization = storyLiveAuthorizationSchema.safeParse(raw.data);
  if (!authorization.success) {
    throw new Error('Invalid live authorization: STORY_LIVE_AUTHORIZATION');
  }
  if (WRITER_ROUTE === undefined || WRITER_ROUTE.transport !== 'live') {
    throw new Error('Invalid live authorization: WRITER_ROUTE');
  }
  const authority = buildAuthority(
    authorization.data,
    WRITER_ROUTE,
    policy,
  );
  return {
    funding: sponsorshipFunding(authorization.data.sponsorship),
    authority,
  };
}

export function effectiveLiveCaps(
  authority: LocalLiveAuthority,
  policy: WriterAdmissionPolicy,
  purpose: WriterPurpose,
): { capMicrousd: string; maxPhysicalDispatches: number } {
  const routeCap = policy[purpose].capMicrousd;
  const routeDispatches = policy[purpose].maxPhysicalDispatches;
  const phase = authority.phaseMaximum(purpose);
  if (phase === undefined) {
    return {
      capMicrousd: routeCap,
      maxPhysicalDispatches: routeDispatches,
    };
  }
  const capMicrousd =
    BigInt(routeCap) < BigInt(phase.capMicrousd) ? routeCap : phase.capMicrousd;
  return {
    capMicrousd,
    maxPhysicalDispatches: Math.min(
      routeDispatches,
      phase.maxPhysicalDispatches,
    ),
  };
}