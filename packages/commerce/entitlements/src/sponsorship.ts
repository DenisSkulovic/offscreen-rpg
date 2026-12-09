import type { EffectiveUsagePolicy } from './policy.js';

/*
 * Sponsored product allowance: a pure predicate. The allowance is an ordinary
 * account-scope lifetime rule named `sponsored-lifetime` published through Usage's
 * policy publication; there is no schema and no new money concept. This predicate
 * only confirms the admitted funding mode is `sponsored` and that exactly one such
 * rule exists, so a missing or duplicated rule can never fall back to spending.
 */

export const SPONSORED_RULE_KEY = 'sponsored-lifetime';

export interface AccountRuleFacts {
  readonly key: string;
  readonly window: { readonly kind: string };
  readonly selector?: unknown;
}

export type SponsoredFundingResult =
  | { readonly status: 'admitted' }
  | {
      readonly status: 'denied';
      readonly reason:
        | 'funding_mode_not_sponsored'
        | 'sponsored_rule_missing'
        | 'sponsored_rule_ambiguous';
    };

const isSponsoredRule = (rule: AccountRuleFacts): boolean =>
  rule.key === SPONSORED_RULE_KEY &&
  rule.window.kind === 'lifetime' &&
  rule.selector === undefined;

export function admitSponsoredFunding(input: {
  readonly effective: Pick<EffectiveUsagePolicy, 'fundingMode'>;
  readonly accountRules: readonly AccountRuleFacts[];
}): SponsoredFundingResult {
  if (input.effective.fundingMode !== 'sponsored') {
    return { status: 'denied', reason: 'funding_mode_not_sponsored' };
  }
  // A same-key rule that is not an unselected lifetime rule is not the allowance
  // and must not be mistaken for it.
  const matches = input.accountRules.filter(isSponsoredRule).length;
  if (matches === 0) {
    return { status: 'denied', reason: 'sponsored_rule_missing' };
  }
  if (matches > 1) {
    return { status: 'denied', reason: 'sponsored_rule_ambiguous' };
  }
  return { status: 'admitted' };
}
