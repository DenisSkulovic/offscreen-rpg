# HOR-C01 | Usage Policy renewal

**When:** 2026-12-02  
**Baseline:** `6308ad907972980cd89a684d519cb63d9e798e04`  
**Authority:** owner HOR direct-main exception  
**Scope:** `packages/commerce/usage-policy` readability and verification layout only; policy semantics unchanged.

## Integrated

- `usageLimitOverrideSchema` derived from `z.strictObject(usageLimitShape).partial()`; manual optional-field duplication removed.
- Redundant fixed-window type assertions removed from `window-semantics.ts`.
- Phase narration on `resolveEffectiveUsagePolicy()` and `resolveUsageAllocationPlan()`.
- Unit tests under `test/unit/`; package `test` script builds then runs `dist/test/unit/*.test.js`.
- Package README: source map, exports, intersection, allocation, windows, microusd, custody boundary.
- Focused override-schema checks for empty partial input and preserved field max bounds.

## Verification

Root workspace install remains blocked by missing `@offscreen/game-authority` consumer.

Isolated temporary project (`/tmp/usage-policy-proof`, pnpm `11.19.0`, lifecycle scripts disabled): `pnpm run build`, `pnpm run typecheck`, `pnpm test` — **37/37 pass**.

See publication receipt for published SHA and `git diff --check`.

## Remaining

- Constant-false dispatch entitlement exports retained for separate consumer reconciliation.