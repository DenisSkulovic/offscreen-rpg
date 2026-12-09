// What a host needs to configure writing runs, start them and schedule recovery.
import type { FundingPolicyProvider } from '../writing/usage.js';
import type { LocalLiveAuthority } from './local-live-funding.js';
import { readLocalLiveAuthority } from './local-live-funding.js';
import { databaseSponsoredFunding } from './database-sponsored-funding.js';
import { readSyntheticFunding } from './synthetic-funding.js';

export { startAdmitted } from './start.js';
export type { StartAdmittedDeps } from './start.js';
export { ensureReconcileSchedule } from './recovery/schedule.js';
export { readSyntheticFunding } from './synthetic-funding.js';
export {
  readLocalLiveAuthority,
  liveAuthorizationDigest,
  storyLiveAuthorizationSchema,
  effectiveLiveCaps,
} from './local-live-funding.js';
export type {
  LocalLiveAuthority,
  LivePermissionBinding,
  LiveMissionKind,
  StoryLiveAuthorization,
} from './local-live-funding.js';

/** Synthetic and live local funding are mutually exclusive composition roots. */
export function composeStoryPlayAuthority(
  env: Record<string, string | undefined>,
  policy: Parameters<typeof readLocalLiveAuthority>[1],
): {
  funding: FundingPolicyProvider | undefined;
  liveAuthority: LocalLiveAuthority | undefined;
} {
  if (
    env.STORY_SYNTHETIC_FUNDING !== undefined &&
    env.STORY_LIVE_AUTHORIZATION !== undefined
  ) {
    throw new Error(
      'Invalid story funding: STORY_SYNTHETIC_FUNDING, STORY_LIVE_AUTHORIZATION',
    );
  }
  const synthetic = readSyntheticFunding(env);
  if (synthetic !== undefined) {
    return { funding: synthetic, liveAuthority: undefined };
  }
  const mission = readLocalLiveAuthority(env, policy);
  if (policy.initialization.transport === 'live') {
    return {
      funding: databaseSponsoredFunding(),
      liveAuthority: mission?.authority,
    };
  }
  return {
    funding: databaseSponsoredFunding(),
    liveAuthority: undefined,
  };
}
export { WRITER_EXECUTION } from '../writing/run.js';
export {
  LIVE_OPENROUTER_CHAT_ENDPOINT,
  LIVE_OPENROUTER_NATIVE_ROUTING,
  LIVE_ROUTE_DIGEST_RESTRICTIONS,
  LIVE_ROUTE_FINANCIAL_POLICY,
  microusdPerMillionTokensToUsd,
  openRouterProviderRouting,
  writerAdmissionPolicy,
  writerRouteConfigurationSchema,
  writerRoutesConfigurationSchema,
} from '../writing/route-policy.js';
export type {
  WriterAdmissionPolicy,
  LiveWriterRouteConfiguration,
  ScriptedWriterRouteConfiguration,
  WriterRouteConfiguration,
  WriterRoutesConfiguration,
} from '../writing/route-policy.js';
export { compositionDigest } from '../writing/composition-digest.js';
export { storyPlayTrustedContext } from '../writing/usage.js';
export type {
  FundingPolicyProvider,
  StoryPlayAuthorityDeps,
} from '../writing/usage.js';
export type { QuoteKeyRing } from '../commands/quote-token.js';
export {
  authorityForMode,
  composeStoryPlayAuthorities,
  isDualStoryPlayRuntime,
  requireAuthorityForMode,
  resolveCommandAuthority,
  runtimeFromAuthority,
  scriptedSelectionAllowed,
  singleConfiguredMode,
} from './story-authority.js';
export type {
  StoryPlayAuthorityByTransport,
  StoryPlayRuntimeContext,
} from './story-authority.js';
