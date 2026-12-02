# HOR-C04 | Execution and settlement readability

**When:** 2026-12-02  
**Baseline:** `c1ee676b88e18b5e2f3e791f1c37f0d2bba0c224`  
**Authority:** owner HOR direct-main exception  
**Scope:** `packages/commerce/usage-custody` helper consolidation, `terminal-receipts.ts` split, orchestration phase narration; no SQL, lock, CAS, or validation semantic changes.

## Integrated

- `src/authority.ts`: `activationReceiptMatches`, `envelopeForRecipe`, `loadVerifiedPlan`, `parseAuthorityVector`, `AuthorityVectorV1`.
- `src/accounting-rows.ts`: `buildWindowDefinition`.
- `src/storage.ts`: `readDbNowMs` (unchanged query and fallback).
- `src/legacy-cutover.ts`: `verifyNoLegacyUnresolvedExposure`.
- `src/observation-validation.ts`: exported `computeObservationDigest`, `partialFromKnownFacts`, `partialFromObservation`; terminal block removed.
- `src/terminal-receipts.ts`: settlement receipt parse/replay, terminal commitment validation, `storedDeliveredResultMatchesObservation`.
- Lifecycle ports: phase narration on `executeOpenOperation`, `reserveAttemptLocked`, `authorizeDispatchLocked`, `finishAttemptLocked`, `applyFinancialUpdates`, `executeCloseLocked`; duplicates replaced with imports.
- README source map updated.

## Helpers consolidated

| Helper | Owner module |
| --- | --- |
| `activationReceiptMatches` | `authority.ts` |
| `envelopeForRecipe` | `authority.ts` |
| `loadVerifiedPlan` | `authority.ts` |
| `parseAuthorityVector` | `authority.ts` |
| `buildWindowDefinition` | `accounting-rows.ts` |
| `readDbNowMs` | `storage.ts` |
| `verifyNoLegacyUnresolvedExposure` | `legacy-cutover.ts` |
| `computeObservationDigest`, `partialFromKnownFacts`, `partialFromObservation` | `observation-validation.ts` |

## Module sizes (lines, after)

| Module | Lines |
| --- | ---: |
| `authority.ts` | 653 |
| `accounting-rows.ts` | 81 |
| `storage.ts` | 205 |
| `legacy-cutover.ts` | 1045 |
| `observation-validation.ts` | 815 |
| `terminal-receipts.ts` | 289 |
| `admission.ts` | 857 |
| `attempts.ts` | 993 |
| `dispatch.ts` | 927 |
| `settlement.ts` | 1430 |
| `recovery.ts` | 1381 |

## Verification

`pnpm --filter @offscreen/usage-custody typecheck` PASS  
`pnpm --filter @offscreen/usage-custody build` PASS  
Offline custody suite **337/337** PASS (pinned workspace deps; schema migration proof against repo migrations).

Cross-package `tools/verification` custody suites: **NOT RUN** (out of package script scope).

`git diff --check`: clean.

## Publication

Published SHA: `cb592fe2f1044026f880a5e9970e183cb4704c1e` on `origin/main` (matches remote HEAD).