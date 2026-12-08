/**
 * Temporary fail-closed gate for live Usage admission.
 *
 * Remove when LIVE-AUTH-01 installs the ratified single-use spending permission
 * association on usage operations (see LOCAL-LIVE-CANDIDATE.md §2).
 */
export function liveSpendingAuthorityReady(): boolean {
  return false;
}