// What a host needs to configure writing runs, start them and schedule recovery.
export { startAdmitted } from './start.js';
export type { StartAdmittedDeps } from './start.js';
export { ensureReconcileSchedule } from './recovery/schedule.js';
export { readSyntheticFunding } from './synthetic-funding.js';
export { WRITER_EXECUTION } from '../writing/run.js';
export {
  LIVE_OPENROUTER_CHAT_ENDPOINT,
  LIVE_OPENROUTER_NATIVE_ROUTING,
  LIVE_PROVIDER_ROUTING_RESTRICTIONS,
  LIVE_ROUTE_DIGEST_RESTRICTIONS,
  LIVE_ROUTE_FINANCIAL_POLICY,
  LIVE_ROUTE_FINANCIAL_POLICY_KEYS,
  microusdPerMillionTokensToUsd,
  openRouterProviderRouting,
  writerAdmissionPolicy,
  writerRouteConfigurationSchema,
} from '../writing/route-policy.js';
export type {
  WriterAdmissionPolicy,
  LiveWriterRouteConfiguration,
  ScriptedWriterRouteConfiguration,
  WriterRouteConfiguration,
} from '../writing/route-policy.js';
export { compositionDigest } from '../writing/composition-digest.js';
export { storyPlayTrustedContext } from '../writing/usage.js';
export type {
  FundingPolicyProvider,
  StoryPlayAuthorityDeps,
} from '../writing/usage.js';
export type { QuoteKeyRing } from '../commands/quote-token.js';
