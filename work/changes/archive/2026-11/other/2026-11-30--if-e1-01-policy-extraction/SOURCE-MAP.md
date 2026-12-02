# IF-E1-01 | source map

Verified `5d2e36946ad2e9237a445d86e64c5d41bd7d001c` via unchanged executable snapshot `f0f842241e1787b22faf89bf257f5e42325e9d83`; local working trees unobserved.

| Source | Delta |
|---|---|
| `packages/story-engine/src/storyteller/usage-policy-resolution.ts::resolveEffectiveUsagePolicy,minimumLimit` | Exact move, old file forwarder. |
| `packages/story-engine/src/storyteller/usage-policy.ts`, `current-authority.ts`, `dispatch-authority.ts` | Preserve existing re-export/import, no caller edit. |
| `tools/chamber/src/main.ts`, `tools/api-integration/test/helpers/usage-policy.ts` and legacy compiled tests | Preserve existing public or compiled paths. |
| `packages/usage-policy/src/usage-policy.ts` | V1 schemas unchanged, new resolver local import. |
