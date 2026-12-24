import type { StreamGuardReason } from './stream-guard.errors.js';

export interface StreamGuardCaps {
  /** N: native events of every kind. */
  readonly events: number;
  /** T: cumulative text UTF-16 code units. */
  readonly textUnits: number;
  /** M: non-text metadata and response-header bytes (UTF-8 JSON). */
  readonly metadataBytes: number;
  /** B: raw transport body bytes, reported by the transport through `recordRawBytes`. */
  readonly rawBytes: number;
}

export interface StreamGuardSnapshot {
  readonly stopReason: StreamGuardReason | undefined;
  readonly doStreamCalls: number;
  readonly sourceCancels: number;
  readonly events: number;
  readonly textUnits: number;
  readonly metadataBytes: number;
  readonly rawBytes: number;
}
