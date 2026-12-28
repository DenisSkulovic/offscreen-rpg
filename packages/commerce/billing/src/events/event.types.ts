import type { SyncOutcome } from '../subscriptions/projection.types.js';

export type ReceiveResult =
  | {
      readonly kind: 'accepted';
      readonly eventId: string;
      readonly duplicate: boolean;
    }
  | {
      readonly kind: 'refused';
      readonly code: 'invalid_signature' | 'livemode_refused';
    };

/** One page of undelivered events: how many it held, how many were new, and where the next starts. */
export interface UndeliveredPage {
  readonly listed: number;
  readonly stored: number;
  readonly next: string | undefined;
}

export type EventOutcome = SyncOutcome | 'ignored' | 'gone' | 'failed';

export type ProcessResult =
  | { readonly kind: 'processed'; readonly outcome: EventOutcome }
  | { readonly kind: 'skipped' }
  | { readonly kind: 'failed'; readonly code: string };
