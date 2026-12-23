import type { SyncOutcome } from '../projection/projection.types.js';

export type ReceiveResult =
  | {
      readonly status: 'accepted';
      readonly eventId: string;
      readonly duplicate: boolean;
    }
  | { readonly status: 'invalid_signature' }
  | { readonly status: 'livemode_refused' };

export type EventOutcome = SyncOutcome | 'ignored' | 'gone' | 'failed';

export type ProcessResult =
  | { readonly status: 'processed'; readonly outcome: EventOutcome }
  | { readonly status: 'skipped' }
  | { readonly status: 'failed'; readonly code: string };
