/** Working quotas (WVW-07 CHANGE "Quotas", PD-6). Plain checks inside the write transaction. */
export const WORKING_QUOTAS = {
  openSetsPerStory: 8,
  entriesPerSet: 512,
  fileBytes: 8 * 1024 * 1024,
  candidateLiveBytes: 8 * 1024 * 1024,
} as const;

export type QuotaViolation =
  'entries-per-set' | 'file-bytes' | 'candidate-live-bytes';

/**
 * `entries` counts every working_file row of the set (rows are never deleted); a write
 * that creates a row needs room for it. `candidateBytesAfter` is the candidate area's live
 * bytes after the write (the scratch area is not counted).
 */
export function checkWriteQuota(input: {
  readonly entries: number;
  readonly createsEntry: boolean;
  readonly fileBytes: number;
  readonly area: 'candidate' | 'scratch';
  readonly candidateBytesAfter: number;
}): QuotaViolation | undefined {
  if (input.createsEntry && input.entries + 1 > WORKING_QUOTAS.entriesPerSet) {
    return 'entries-per-set';
  }
  if (input.fileBytes > WORKING_QUOTAS.fileBytes) {
    return 'file-bytes';
  }
  if (
    input.area === 'candidate' &&
    input.candidateBytesAfter > WORKING_QUOTAS.candidateLiveBytes
  ) {
    return 'candidate-live-bytes';
  }
  return undefined;
}
