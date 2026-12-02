# Usage

`@offscreen/usage` is the Node-only commerce workspace for **provider expense**, **budget enforcement**, and (future) **service-credit accounting**. It owns Drizzle schema for operations, attempts, allocations, generation claims and budget-scope authority rows; transactional admission, reservation, dispatch, settlement, recovery and operator scope publication; and the pure accounting algebra that maps envelope partitions and per-window scalar projections onto those rows.

Existing Storyteller **funding**, **run**, **attempt**, and **allocation** tables are future Usage ownership candidates—they are not Pricing or Billing tables. Grant and platform-policy schema ownership stays **deferred** until foreign-key reconciliation. **Service credits**, **subscriptions**, and **payments** are **not implemented** in this package.

Contract: [CONTRACT.md](CONTRACT.md). Capability and permission semantics live in [@offscreen/entitlements](../entitlements/CONTRACT.md); budget allocation math is exported from `@offscreen/usage/budgets` (`src/budgets/`). This package enforces atomic reserves, debits and physical records under PostgreSQL role isolation.

## Runtime and operator entrypoints

| Factory | Role | Surface |
| --- | --- | --- |
| `createUsageService(database, authority)` | `runtime` | `openOperation`, `resolveInvocation`, `reserveAttempt`, `authorizeDispatch`, `consumePermit`, `finishAttempt`, `inspectOperation`, `closeOperation` |
| `createUsageAdmin(database, authority, lookupClaimed)` | `operator` | `publishScopeSnapshot`, `bindGrant`, `closeAbandonedOperation`, `reconcileClaimedAttempt`, plus shared inspection |

Both factories require a frozen `TrustedAuthority` (protected target identity, trusted route, optional fixture activation, and injected admission/terminal/legacy verifiers). Every mutating call runs through `createUsageStore` → `runLocked`: method authorization, a **read committed** transaction, `SET LOCAL search_path`, advisory lock, protected-session verification, callback, commit.

Package exports: root factory types, `createUsageService` / `createUsageAdmin`, and `./schema` for migration registration. Internal modules stay private to the package.

## Accounting lifecycle

Operation envelopes use **E = A + U + P** (envelope = actual + unallocated + pending) across five metrics. Admission opens the envelope from the resolved allocation plan; each child reservation moves vectors from unallocated → pending without touching storyteller funding counters (`accountReservedDeltaForChildReserve` is zero). Dispatch commits one pending request into actual. Settlement applies known provider consumption, may record overrun beyond pending caps, and adjusts reserved/settled microusd on funding rows. Close releases remaining unallocated + pending.

Per-budget **window** rows mirror the same identity on a single metric quantity, updated independently during reserve, dispatch, settlement and close paths. Pure transitions live in `accounting/accounting.ts`; row hydration (`partitionFromOperation`, `accountingFromOperation`, `windowFromRow`) lives in `accounting/accounting-rows.ts`.

## Source layout

```text
src/
  budgets/             Allocation plan resolver, budget types and window semantics (`@offscreen/usage/budgets`)
  accounting/          Envelope algebra and allocation correspondence
  authority/           Grants, scope pointers and publication policies
  execution/           Admission, attempts, dispatch, permits
  settlement/          Settlement, recovery, claims and terminal validation
  history/             Usage projection, legacy facts, cutover planning and new-history facts
  persistence/         Protected session catalog, policy and transactional store
  schema/              Drizzle table declarations (unchanged public subpath)
  contracts.ts         Shared types and result codes
  encoding.ts          Canonical encoding helpers
  index.ts             Public re-exports
  operator.ts          Operator factory
  result.ts            Result helpers
  runtime-factory.ts   Runtime factory
```

## Dependencies

- `@offscreen/db` — transactions, advisory locks, error classification
- `@offscreen/entitlements` — effective policy and dispatch-authority shapes used during admission
- `@offscreen/usage/budgets` — allocation plans, budget snapshots, classification and metric vector types (re-exported readonly from `contracts.ts`)
- `@offscreen/story-persistence` — storyteller funding/run/grant tables joined during mutations
- `drizzle-orm`, `zod` (authority parsing only in selected paths)

No Story Engine import; story-persistence does not depend on usage.

## Historical liability vs cutover planning

Story Engine source retirement removed the live writer path, but PostgreSQL still holds settled Storyteller attempts, generation rows and optional operation links. Those rows remain budget liabilities until a trusted witness map proves each settled attempt payable or provider-free.

`history/legacy-facts.ts` owns that enforcement surface: canonical row normalization and digests, bounded legacy-fact evidence validation, the synchronous `VerifyLegacyFact` port, locked `resolveLegacyFactLocked` reconstruction, and `verifyNoLegacyUnresolvedExposure` (admission/dispatch must refuse while legacy attempts stay reserved, dispatched or uncertain).

`history/legacy-cutover.ts` is the administrative cutover planner only: lane/readiness checks, lane-wide quiescence, deterministic history-digest construction, generation-claim addition planning, and `planLegacyCutover` under the shared financial advisory lock. Cutover consumes verified facts from the legacy-facts module; it does not redefine liability rules.

Both modules stay necessary after source retirement: runtime and projection paths must honor historical metering without Story Engine code, while operators still need a bounded, hash-stable plan before activating a new-exclusive lane.

## Qualification and tests

Offline qualification: `pnpm --filter @offscreen/usage test` (build, then compiled `'dist/test/unit/**/*.test.js'`).

Cross-package integration (requires `@offscreen/inference` dist): `pnpm --filter @offscreen/usage test:integration` → `dist/test/integration/*.test.js`.

`tools/verification` custody suites are **NOT RUN** by the package `test` script.