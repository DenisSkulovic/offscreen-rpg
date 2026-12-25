/** The call whose record is read. */
export interface ChargedCall {
  readonly effectId: string;
  readonly model: string;
  /** The execution host it was routed to; null when that was not recorded. */
  readonly host: string | null;
}

export type ChargeRecord =
  | { readonly kind: 'cost'; readonly costUsd: string }
  /** The record names another model or host than the call's. */
  | { readonly kind: 'other_identity'; readonly code: 'model' | 'host' }
  | {
      readonly kind: 'unavailable';
      readonly code: 'http_error';
      readonly status: number;
    }
  | {
      readonly kind: 'unavailable';
      readonly code:
        | 'no_provider'
        | 'read_failed'
        | 'too_large'
        | 'malformed'
        | 'incomplete'
        | 'other_record'
        | 'byok'
        | 'no_cost'
        | 'invalid_cost';
    };
