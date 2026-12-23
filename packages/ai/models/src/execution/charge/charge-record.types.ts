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
  | { readonly kind: 'other_identity'; readonly reason: 'model' | 'host' }
  | {
      readonly kind: 'unavailable';
      /** A fixed label, or `http-` and the status. */
      readonly reason: string;
    };
