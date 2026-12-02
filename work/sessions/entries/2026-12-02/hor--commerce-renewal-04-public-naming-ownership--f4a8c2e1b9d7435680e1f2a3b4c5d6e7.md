# HOR Commerce Renewal 04 | Public naming and ownership

**When:** 2026-12-02  
**Baseline:** `0146d72bfd451bc3d04c23bbc79335b87a40c8bf`  
**Authority:** owner HOR direct-main exception  
**Scope:** public TypeScript identifier renames in `@offscreen/usage` and current consumers; current Commerce README/contract ownership language. No SQL, table, receipt field, error literal, permit brand, environment variable, algorithm, signature or authorization changes. No compatibility aliases.

## Integrated

Renamed symbols (references only; literal error-code values unchanged):

| Before | After |
| --- | --- |
| `createUsageCustody` | `createUsageService` |
| `createUsageCustodyOperator` | `createUsageAdmin` |
| `createCustodyStore` | `createUsageStore` |
| `CustodyStore` | `UsageStore` |
| `CustodyCode` | `UsageErrorCode` |
| `CUSTODY_CODES` | `USAGE_ERROR_CODES` |
| `CUSTODY_ADVISORY_LOCK_KEY` | `USAGE_ADVISORY_LOCK_KEY` |

Consumer references updated: `packages/ai/inference/src/guard-contract.ts`, `tools/inference-custody/src/cli.ts`, `tools/verification/suites/packages/inference/{fixture-db.mjs,qualify.test.mjs}`, `work/changes/open/inference-foundation/OPERATOR-QUALIFICATION-CONSTRUCTION.md`.

Commerce documentation: `packages/commerce/{README,usage,entitlements,billing,pricing}/README.md`, `packages/commerce/entitlements/CONTRACT.md` (usage README heading **Usage**; ownership boundaries for Usage, Entitlements, Pricing, Billing; storyteller funding/run/attempt/allocation as future Usage candidates; deferred grant/platform-policy FK; service credits/subscriptions/payments not implemented).

## Verification

| Gate | Result |
| --- | --- |
| Clean `dist/` rebuild | PASS (removed usage + entitlements `dist/` before compile) |
| `@offscreen/entitlements` typecheck | PASS (package-local `tsc --noEmit`) |
| `@offscreen/entitlements` build | PASS |
| `@offscreen/entitlements` unit suite | **12/12** PASS |
| `@offscreen/usage` typecheck | PASS |
| `@offscreen/usage` build | PASS |
| `@offscreen/usage` unit suite | **362/362** PASS |
| **Combined offline** | **374/374** PASS |
| `@offscreen/inference` build/typecheck | **NOT RUN** |
| `@offscreen/inference-custody-cli` build | **NOT RUN** |
| `tools/verification` inference qualify suite | **NOT RUN** |
| Root `pnpm install` | **BLOCKED** (`apps/api` missing `@offscreen/game-authority` workspace) |

## Publication

Integrating commit on exclusive `main`; `origin/main` HEAD verified equal after mandatory push (SHA equals this receipt’s commit).