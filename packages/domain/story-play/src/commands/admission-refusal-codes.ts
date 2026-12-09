import type { StoryCreationRefused } from '@offscreen/stories';
import type { DenyReason } from '@offscreen/usage';
import type { discoverMonetaryPolicy } from '@offscreen/usage/composition';
import type { PlayRefusalReason } from './eligibility.js';
import type { LaunchQuoteRefusal } from './quotes.js';

type Underscored<S extends string> = S extends `${infer Head}-${infer Tail}`
  ? `${Head}_${Underscored<Tail>}`
  : S;

type FundingReason = Extract<
  Awaited<ReturnType<typeof discoverMonetaryPolicy>>,
  { status: 'denied' }
>['reason'];

/** Live transport refusals raised by Story Play command composers before Usage opens work. */
export const STORY_PLAY_LIVE_ADMISSION_REFUSALS = [
  'live_permission_mismatch',
  'live_permission_missing',
  'live_sponsorship_mismatch',
  'live_opening_policy_required',
  'live_purpose_not_permitted',
  'live_cap_exceeded',
  'live_dispatch_cap_exceeded',
  'live_permission_expired',
  'live_permission_forbidden',
] as const;

export type StoryPlayLiveAdmissionRefusalCode =
  (typeof STORY_PLAY_LIVE_ADMISSION_REFUSALS)[number];

/** Every `code` a quote or command composer can refuse with, for the host's closed table. */
export type AdmissionRefusalCode =
  | LaunchQuoteRefusal
  | Underscored<PlayRefusalReason>
  | FundingReason
  | DenyReason
  | StoryPlayLiveAdmissionRefusalCode
  | 'insufficient_allowance'
  | 'quote_invalid'
  | 'quote_expired'
  | 'operation_conflict'
  | 'not_available'
  | 'retry_not_eligible'
  | 'invalid_input'
  | 'hold_not_permitted'
  | 'inspection_not_permitted'
  | 'copy_first';

export function eligibilityRefusalCode(
  reason: PlayRefusalReason,
): Underscored<PlayRefusalReason> {
  return reason.replaceAll('-', '_') as Underscored<PlayRefusalReason>;
}

export function fundingRefusalCode(
  reason: FundingReason,
): AdmissionRefusalCode {
  return reason === 'rule_headroom' ? 'insufficient_allowance' : reason;
}

export function usageRefusalCode(reason: DenyReason): AdmissionRefusalCode {
  return reason === 'rule_headroom' ? 'insufficient_allowance' : reason;
}

export function storyCreationRefusalCode(
  kind: StoryCreationRefused['outcome']['kind'],
): AdmissionRefusalCode {
  switch (kind) {
    case 'not-available':
      return 'not_available';
    case 'copy-first':
      return 'copy_first';
    case 'operation-conflict':
      return 'operation_conflict';
  }
}
