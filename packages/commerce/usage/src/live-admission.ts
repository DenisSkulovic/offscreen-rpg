/**
 * Temporary fail-closed gate for live Usage admission.
 *
 * Remove when LIVE-ACTIVATE-01 integrated proof is reviewed and the activate
 * candidate replaces this implementation (see LOCAL-LIVE-CANDIDATE.md §2).
 */
export function liveSpendingAuthorityReady(): boolean {
  if (process.env.USAGE_TEST_LIVE_FENCE_OPEN === '1') {
    return true;
  }
  return false;
}