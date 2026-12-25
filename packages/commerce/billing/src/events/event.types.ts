import type { SyncOutcome } from '../projection/projection.types.js';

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

export type EventOutcome = SyncOutcome | 'ignored' | 'gone' | 'failed';

export type ProcessResult =
  | { readonly kind: 'processed'; readonly outcome: EventOutcome }
  | { readonly kind: 'skipped' }
  | { readonly kind: 'failed'; readonly code: string };
