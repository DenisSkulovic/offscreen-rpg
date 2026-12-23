import {
  MAX_WORKING_BODIES,
  MAX_WORKING_TOTAL_BYTES,
} from '../../reading/search/ranking-bounds.rules.js';

/**
 * An edition whose not-yet-indexed text fits the working bound (64 MiB, 500 bodies) is pinned
 * `eager`; a larger one is pinned `on-demand` and nothing is indexed (OD-W10-1).
 */
export function choosePinMode(
  unindexed: readonly { readonly byte_length: number }[],
): 'eager' | 'on-demand' {
  const bytes = unindexed.reduce((sum, row) => sum + row.byte_length, 0);
  return bytes <= MAX_WORKING_TOTAL_BYTES &&
    unindexed.length <= MAX_WORKING_BODIES
    ? 'eager'
    : 'on-demand';
}
