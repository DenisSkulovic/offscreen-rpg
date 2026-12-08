/**
 * Candidate retirement of the LIVE-AUTH temporary fence (`live-admission.ts`).
 *
 * Do not import from production paths until ChatGPT reviews LIVE-ACTIVATE-01 integrated
 * proof. Swapping this export for `liveSpendingAuthorityReady` in `live-admission.ts`
 * is the intended one-line activation step after review.
 */
export function liveSpendingAuthorityReady(): boolean {
  return true;
}