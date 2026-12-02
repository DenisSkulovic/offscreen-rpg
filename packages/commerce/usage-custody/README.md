# Usage custody

`@offscreen/usage-custody` is the Node-only commerce workspace that owns inference financial persistence: Drizzle schema for operations, attempts, allocations, generation claims and budget-scope authority rows; transactional admission, reservation, dispatch, settlement, recovery and operator scope publication; and the pure accounting algebra that maps envelope partitions and per-window scalar projections onto those rows.

Contract: [CONTRACT.md](CONTRACT.md). Allocation semantics live in [@offscreen/usage-policy](../usage-policy/CONTRACT.md); this package enforces atomic reserves, debits and physical records under PostgreSQL role isolation.

## Runtime and operator entrypoints

| Factory | Role | Surface |
| --- | --- | --- |
| `createUsageCustody(database, authority)` | `runtime` | `openOperation`, `resolveInvocation`, `reserveAttempt`, `authorizeDispatch`, `consumePermit`, `finishAttempt`, `inspectOperation`, `closeOperation` |
| `createUsageCustodyOperator(database, authority, lookupClaimed)` | `operator` | `publishScopeSnapshot`, `bindGrant`, `closeAbandonedOperation`, `reconcileClaimedAttempt`, plus shared inspection |

Both factories require a frozen `TrustedAuthority` (protected target identity, trusted route, optional fixture activation, and injected admission/terminal/legacy verifiers). Every mutating call runs through `createCustodyStore` → `runLocked`, which validates the live session against the protected target before opening a serializable transaction and advisory lock.

Package exports: root factory types, `createUsageCustody` / `createUsageCustodyOperator`, and `./schema` for migration registration. Internal modules (`accounting-rows`, `result`, legacy cutover helpers, etc.) stay private to the package.

## Accounting lifecycle

Operation envelopes use **E = A + U + P** (envelope = actual + unallocated + pending) across five metrics. Admission opens the envelope from the resolved allocation plan; each child reservation moves vectors from unallocated → pending without touching storyteller funding counters (`accountReservedDeltaForChildReserve` is zero). Dispatch commits one pending request into actual. Settlement applies known provider consumption, may record overrun beyond pending caps, and adjusts reserved/settled microusd on funding rows. Close releases remaining unallocated + pending.

Per-budget **window** rows mirror the same identity on a single metric quantity, updated independently during reserve/settle/close paths.

Pure transitions live in `src/accounting.ts`. Row hydration (`partitionFromOperation`, `accountingFromOperation`, `windowFromRow`, `buildWindowDefinition`) lives in internal `src/accounting-rows.ts`. Shared authority helpers (`activationReceiptMatches`, `envelopeForRecipe`, `loadVerifiedPlan`, `parseAuthorityVector`) live in `src/authority.ts`; DB clock (`readDbNowMs`) in `src/storage.ts`; legacy admission guard (`verifyNoLegacyUnresolvedExposure`) in `src/legacy-cutover.ts`.

## Source map

| Area | Modules |
| --- | --- |
| Schema | `src/schema/{authority,operations,allocations,index}.ts` |
| Accounting | `src/accounting.ts`, `src/accounting-rows.ts` |
| Authority & scope | `src/authority.ts`, `src/scope-pointers.ts`, `src/scope-policies.ts`, `src/history.ts`, `src/legacy-history.ts` |
| Lifecycle ports | `src/admission.ts`, `src/attempts.ts`, `src/dispatch.ts`, `src/dispatch-identity.ts`, `src/permits.ts`, `src/settlement.ts`, `src/recovery.ts` |
| Claims & correspondence | `src/generation-claims.ts`, `src/allocation-correspondence.ts`, `src/observation-validation.ts`, `src/terminal-receipts.ts` |
| Operator | `src/operator.ts` |
| Legacy cutover | `src/legacy-cutover.ts`, `src/legacy-history.ts`, `src/new-history.ts` |
| Protected session | `src/session-policy.ts`, `src/session-catalog.ts`, `src/storage.ts` |
| Shared | `src/contracts.ts`, `src/encoding.ts`, `src/result.ts`, `src/runtime-factory.ts` |

## Dependencies

- `@offscreen/db` — transactions, advisory locks, error classification
- `@offscreen/usage-policy` — allocation plans, budget snapshots, classification and metric vector types (re-exported readonly from `contracts.ts`)
- `@offscreen/story-persistence` — storyteller funding/run/grant tables joined during mutations
- `drizzle-orm`, `zod` (authority parsing only in selected paths)

No Story Engine import; story-persistence does not depend on usage-custody.

## Qualification and tests

Offline qualification is `pnpm --filter @offscreen/usage-custody build && pnpm --filter @offscreen/usage-custody test` (compiled `dist/test/*.test.js`). Suites cover pure accounting, admission, dispatch identity, settlement, recovery, authority/session catalog negatives, schema shape, and cross-package recovery lookup fixtures where present. Tests do not start PostgreSQL, Temporal, or live providers unless explicitly marked in a given file.

Native funded-lane qualification, deployment and operator CLI acceptance are owned outside this package (see inference-foundation qualification docs). Cross-package verifier suites under `tools/verification` are **NOT RUN** by the package `test` script.