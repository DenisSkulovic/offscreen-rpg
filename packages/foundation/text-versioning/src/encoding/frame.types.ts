export type ContentEncoding = 'raw' | 'zstd' | 'zstd-delta';

export interface Frame {
  readonly encoding: ContentEncoding;
  readonly payload: Buffer;
}

export interface AdmissionLimits {
  /** Inputs strictly larger than this many bytes need a permit. */
  readonly thresholdBytes: number;
  readonly permits: number;
  readonly maxWaiters: number;
}

export const MAX_TEXT_BYTES = 8_388_608;

export const DEFAULT_ADMISSION: AdmissionLimits = {
  thresholdBytes: 1_048_576,
  permits: 4,
  maxWaiters: 64,
};
