/**
 * Live Usage admission gate (LIVE-ACTIVATE-01).
 *
 * Spending permission association and lane authority checks enforce live custody;
 * this gate records that the ratified permission machinery is active on this branch.
 */
export function liveSpendingAuthorityReady(): boolean {
  return true;
}