import type { discoverMonetaryPolicy } from '@offscreen/usage/composition';
import type { PlayRefusalReason } from './head.js';
import type { LaunchQuoteResult } from './quote.js';

type Underscored<S extends string> = S extends `${infer Head}-${infer Tail}`
  ? `${Head}_${Underscored<Tail>}`
  : S;

type FundingReason = Extract<
  Awaited<ReturnType<typeof discoverMonetaryPolicy>>,
  { status: 'denied' }
>['reason'];

/** Every `code` a quote or command composer can refuse with, for the host's closed table. */
export type AdmissionRefusalCode =
  | Extract<LaunchQuoteResult, { status: 'refused' }>['code']
  | Underscored<PlayRefusalReason>
  | FundingReason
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
