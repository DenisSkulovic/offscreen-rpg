import type { StoryCreationRefused } from '@offscreen/stories';
import type { DenyReason } from '@offscreen/usage';
import type { PlayRefusalReason } from './eligibility.js';
import type { LaunchQuoteRefusal } from './quotes.js';

type Underscored<S extends string> = S extends `${infer Head}-${infer Tail}`
  ? `${Head}_${Underscored<Tail>}`
  : S;

/** Live transport refusals raised by Story Play command composers before Usage opens work. */
export const STORY_PLAY_LIVE_ADMISSION_REFUSALS = [
  'live_opening_policy_required',
  'live_cap_exceeded',
  'live_dispatch_cap_exceeded',
] as const;

export type StoryPlayLiveAdmissionRefusalCode =
  (typeof STORY_PLAY_LIVE_ADMISSION_REFUSALS)[number];

/** Every `code` a quote or command composer can refuse with, for the host's closed table. */
export type AdmissionRefusalCode =
  | LaunchQuoteRefusal
  | Underscored<PlayRefusalReason>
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

/** A spending limit without room is the participant's `insufficient_allowance`. */
export function fundingRefusalCode(reason: DenyReason): AdmissionRefusalCode {
  return reason === 'account_limit_exceeded' ||
    reason === 'platform_limit_exceeded'
    ? 'insufficient_allowance'
    : reason;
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
