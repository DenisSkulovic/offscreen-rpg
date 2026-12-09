// What a host needs to configure writing runs, start them and schedule recovery.
export { startAdmitted } from './start.js';
export type { StartAdmittedDeps } from './start.js';
export { ensureReconcileSchedule } from './recovery/schedule.js';
export { readSyntheticFunding } from './synthetic-funding.js';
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
  requireAuthorityForMode,
  scriptedSelectionAllowed,
  storyPlayRuntime,
} from './story-authority.js';
export type {
  StoryPlayAuthorityByTransport,
  StoryPlayRuntimeContext,
} from './story-authority.js';
