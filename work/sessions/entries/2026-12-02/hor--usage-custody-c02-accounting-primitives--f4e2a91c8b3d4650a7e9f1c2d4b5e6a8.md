# HOR-C02 | Usage Custody accounting and shared primitives

**When:** 2026-12-02  
**Baseline:** `0cd4e9f5eb8714e7e3537b4e2e47541e49cbe2be`  
**Authority:** owner HOR direct-main exception  
**Scope:** `packages/commerce/usage-custody` housekeeping only; no SQL, transaction or arithmetic semantic changes.

## Integrated

- Internal `src/accounting-rows.ts`: `partitionFromOperation`, `accountingFromOperation`, `windowFromRow`.
- Internal `src/result.ts`: generic `ok` / `refused`; nine modules deduplicated (legacy/history specialized constructors unchanged).
- `contracts.ts`: `MetricVectorV1` and `UsageClassificationV1` as readonly aliases of `@offscreen/usage-policy/budget-policy`.
- `dispatch-identity.ts`: shared `wireFromAttempt` and `wireExactMatch` (attempts, dispatch, permits).
- `accounting.ts`: phase narration for child reserve, dispatch, settlement, overrun and closure (E = A + U + P, funding vs windows).
- `test/authority.test.ts`: removed obsolete Story Engine forwarding test; classifier path `../../../../foundation/db/dist/src/transaction/errors.js`.
- README: engineering tour of runtime/operator surfaces, lifecycle, source map, deps and qualification limits.

## Verification

Root `pnpm install` blocked by missing `@offscreen/game-authority` consumer (`apps/api`).

Isolated temporary project (`/tmp/usage-custody-proof-v2`, pnpm `11.19.0`, seven-package closure): `typecheck` PASS, `build` PASS, offline custody suite **335/337** pass; two `schema.test` cases require repo-root `packages/foundation/db/migrations` paths (NOT RUN in isolated tree).

Cross-package `tools/verification` custody suites: **NOT RUN** (out of package script scope).

`git diff --check`: clean.

## Publication

See commit message on `origin/main` after push.