import type { discoverMonetaryPolicy } from '@offscreen/usage/composition';
import type { PlayRefusalReason } from './eligibility.js';
import type { LaunchQuoteResult } from './quotes.js';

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

/** Thrown inside a transaction body so that every write rolls back. Has no `code` member:
 * `financeTransaction` would take that for a database failure. */
export class AdmissionRefused extends Error {
  constructor(readonly refusal: string) {
    super(`admission refused: ${refusal}`);
    this.name = 'AdmissionRefused';
  }
}

/** Refuses the command in progress; the transaction rolls back. */
export const refuse = (code: string): never => {
  throw new AdmissionRefused(code);
};

export interface Refused {
  readonly status: 'refused';
  /** A launch code, or the funding refusal's own reason. */
  readonly code: string;
}

export interface Unknown {
  /** The transaction body completed and COMMIT was not acknowledged: read the status. */
  readonly status: 'commitUnknown';
}

export const refused = (code: string): Refused => ({ status: 'refused', code });
