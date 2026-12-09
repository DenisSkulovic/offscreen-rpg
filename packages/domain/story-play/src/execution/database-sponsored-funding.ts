import type { FundingPolicyProvider } from '../writing/usage.js';

/*
 * Ordinary live play spends through the payer the finance transaction locks. Sponsorship,
 * caps and lane eligibility are enforced inside that transaction; this provider only names
 * the sponsored funding mode so Entitlements can admit the lifetime account rule.
 */

/** Far-future placeholder; live transport uses each operation deadline as authority expiry. */
const SPONSORED_FUNDING_HORIZON = '2099-01-01T00:00:00.000Z';

/** Database-backed sponsored mode for configured live routes without env designation. */
export function databaseSponsoredFunding(): FundingPolicyProvider {
  return async () => ({
    fundingMode: 'sponsored',
    validUntil: SPONSORED_FUNDING_HORIZON,
  });
}