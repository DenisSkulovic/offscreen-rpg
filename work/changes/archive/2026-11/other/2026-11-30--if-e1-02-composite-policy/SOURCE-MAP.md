# IF-E1-02 | source map

Verified `5d2e36946ad2e9237a445d86e64c5d41bd7d001c` via unchanged executable snapshot `f0f842241e1787b22faf89bf257f5e42325e9d83`; local working trees unobserved.

`packages/usage-policy/src/usage-policy.ts::usageWindowDefinitionSchema,effectiveUsagePolicySchema,policyIdSchema` are existing strict schemas. Existing `window-accounting.ts::fixedPeriod` computes epoch anchored periods and legacy reserve-time attribution; new pure helper changes no legacy path. New selected API in [POLICY-CONSTRUCTION](../../../../open/inference-foundation/POLICY-CONSTRUCTION.md).
