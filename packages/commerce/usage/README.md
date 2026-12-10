# @offscreen/usage

**Requirements: [REQUIREMENTS.md](REQUIREMENTS.md).** Cross-package spending obligations: [spending contract](../../../docs/technical/platform/spending-and-entitlements.md). This README is the source map, consumer list, known gaps and verification notes, inspected at `main` `19de59dea` on 2026-12-09.

Provider-expense custody: whole-task envelopes, reservations, one-use dispatch permits, exact settlement, holds and protected operator recovery, on native PostgreSQL/Drizzle with one finance advisory lock. Private workspace (`private: true`). Built by [USG-D01-01](https://github.com/DenisSkulovic/offscreen-rpg/blob/cfa863550be962b04e1a169fdfb408936dc654e9/work/changes/archive/2026-12/other/2026-12-04--usg-d01-01-provider-expense-custody/CHANGE.md), corrected by [USG-D01-02](https://github.com/DenisSkulovic/offscreen-rpg/blob/3d1c7b381e3695fa0bbcf0a10d042e2837d43f33/work/changes/archive/2026-12/other/2026-12-05--usg-d01-02-released-hold-recovery/CHANGE.md), extended by ADM-D01 A, LIVE-ACTIVATE-01 and the Story Play dual execution-mode checkpoint. Funded production activation is not provided.

## Exports and consumers

| Subpath | Content | Consumers |
| --- | --- | --- |
| `@offscreen/usage` | `inspectOperation` (read-only) and the types `DenyReason`, `OperationLocator`, `ReadScope`, `OperationInspection`, `FinancialDisposition` | Story Play (`commands/retry.ts`, `writing/attempts/close.ts`, refusal-code types) |
| `@offscreen/usage/composition` | `financeTransaction` and the transaction-scoped forms: open, reserve, authorize, claim and consume permit, observe, release, close, inspect, `bindRun`, `lockActorAndPayer`, `discoverMonetaryPolicy`, `checkSponsoredAllowance`, `checkCombinedAffordability`, `publicationClearance`, `readOperationExpense`; the plain reads `findUsageLane` (lane discovery, not eligibility) and `readOperationIdentity` (immutable operation metadata on the caller's executor, not clearance, authorization or permission to dispatch) | Story Play only; ESLint (`eslint.config.mjs`) and dependency-cruiser (`usage-composition-importers`) restrict importers |
| `@offscreen/usage/administration` | Server only: `createAccountAdministration(db, { environment, grants })` with `readAccountUsage` and `setAccountAllowance` | `@offscreen/admin`, composed by the API's local Offscreen Control (`apps/api/src/bootstrap/local-admin.ts`) |
| `@offscreen/usage/reconcile-held-generation` | Prepare and run the protected `reconcile_attempt` for a held live attempt from qualified supplier metadata | `infra/development/reconcile-held-openrouter-generation.mjs` (loads the built file); Story Play live-finality tests |
| `@offscreen/usage/db` | The seven Drizzle tables | `tools/db-migrations` schema registry and its identity test. No production consumer queries Usage tables |

Operator commands (`executeAdminCommand`: create and configure lanes, create and control accounts, publish policy, reconcile, acknowledge, resume) are package-private, reached only through the subpaths above and the local scripts below. There is no public permit or command API.

Other consumers of the tables and commands:

- **Migrations** in `packages/foundation/db/migrations/`: `0001_provider_expense_custody` creates the tables and revokes PUBLIC and `game_runtime`; `0014` adds lane transport and mode; `0015_live_permission_association`; `0017`; `0018_usage_policy_lane` fills `lane_id` from each revision's unique publish receipt and refuses a missing or ambiguous one.
- **Grants, local development only:** [usage-custody-grants.sql](../../../infra/development/usage-custody-grants.sql) for the composed gameplay runtime, [admin-allowance-grants.sql](../../../infra/development/admin-allowance-grants.sql) for the `game_admin_allowance` login. `@offscreen/admin` checks both logins at startup (`src/db/permissions.ts`).
- **Local provisioning:** `infra/development/synthetic-funding.mjs` (scripted lane and sponsored accounts); `live-funding.mjs`, `provision-live.mjs`, `activate-live-lane.mjs`, `live-operator.mjs` (live lane, payer with zero allowance, resume).
- **Story Play erasure** locks funded attempts by `usage_operation_id` and never deletes Usage rows.

Adjacent owners: [Entitlements](../entitlements/CONTRACT.md) (capability permission), [Models](../../../docs/technical/platform/inference.md) (wire, transport, metering), Story Play (composition, durable execution, publication), [Billing](../billing/README.md) and [Pricing](../pricing/README.md) (customer money; candidates).

## Source map

| File | Responsibility |
| --- | --- |
| `src/composition/finance.ts` | The one transaction runner: opens the transaction, takes the finance lock, classifies refusal, conflict and commit-unknown |
| `src/operations.ts` | Open (T0), reserve (T1), close, release, inspect; the one stored-admission reconstruction and authority check (also used by authorize), lane, rule and snapshot checks |
| `src/dispatch.ts` | Authorize (T2), permit claim and synchronous consume |
| `src/settlement.ts` | Observations, the one reserved-attempt release write (`recordRelease`), final charge, hold reasons and incidents |
| `src/admin.ts` | Protected operator commands and policy publication |
| `src/account-administration.ts` | Local allowance read and lane-bound write; replays `local-account-allowance-v1` receipts and writes `-v2` |
| `src/db/queries.ts` | Finance lock, the shared A/P/U/H expressions for totals and rule sums, windows, the trusted latest-policy read, lane eligibility, the exact unresolved-incident predicate, and the operation identity read for the composer |
| `src/budgets.ts` | Pure rule, snapshot and continuity logic, and the `sponsored-lifetime` key and plain-lifetime predicate shared by admission, administration and expense reads; `deriveTotals` is a test-only specification of the SQL totals |
| `src/money.ts` | Exact decimal and micro-USD arithmetic |
| `src/composition/*` | Admission helpers including lane lookup, clearance, durable run binding, expense read |
| `src/db/tables.ts` | Schema; CHECKs constrain shape only, transitions are owned by the code above |

Starting symbols: `financeTransaction`, `openIn`, `authorizeDispatch`, `observeAttempt`, `executeAdminCommand`.

## Known gaps

- **Concurrency and failure isolation not built.** One possibly sent attempt per lane, and one open operation per live lane, so one unresolved attempt stops every payer on the lane. These E1 restrictions stay binding until a successor meets the ratified [concurrent funded execution](REQUIREMENTS.md#required-behavior) requirement and [qualification envelope](REQUIREMENTS.md#bounds). An attempt with no provider effect ID and no affirmative non-execution evidence holds it indefinitely; no operator runbook exists for that case.
- **One global finance lock.** All finance work across lanes and payers serializes on advisory lock `714092631`.
- **History scans.** Admission and the administration read sum all platform history under the lock. Gameplay admission measured about 1.0–1.2 s at 100,000 operations, against the p95 ≤ 100 ms objective at 1,000,000; the collision with the 1 s lock wait was not reproduced. The USG-D01 E2 successor is deferred by owner priority (2026-12-10): its latest candidate `8612861fa` and [committee pass 04](https://github.com/DenisSkulovic/offscreen-rpg/blob/39478dcefe5933ad40aad61ece8d78a580bd1825/work/designs/open/usage/committee/pass-04.md) (REVISE AND RE-DEFEND, R04-H01–H05 High) are on the design branch `design/usg-d01-e2-simplified`; none is selected.
- **Recovery gaps.** `ackRefusal` (`src/admin.ts`) always refuses `amount_conflict` (`invoice_correction_unresolved`), refuses `effect_conflict`, `route_anomaly` and `reported_conflict` whenever custody is incompatible or the attempt is unsettled, and refuses `state_mismatch` whenever custody is incompatible or the attempt is neither settled nor released without effect. Those cases have no recovery through the current commands, so their lane cannot be resumed. `reported_conflict` itself is acknowledgeable once settled with compatible custody.
- **Owner-ratified 2026-12-10 behavior not built** ([requirements](REQUIREMENTS.md#required-behavior)), deferred with E2: operation-local incident isolation without unknown thresholds; maintenance suspension of fresh funded work with exact activation; the 100,000-operation account qualification row; and the first allowance for an account with history, which today publishes immediately instead of refusing with `allowance_preparation_required`.
- **Caller-trusted inputs.** `reserveAttempt` trusts the composer's bound (Models must derive it as price × native maxima, rounded up); `observedAt` is caller time (not used in predicates); the account owner check depends on the composer's authority callback.
- **Retired paths kept for compatibility.** Live-permission mission spending (`live_permission_*` columns, migration 0015) and story-scope policy are refused for new work and kept only while stored operations depend on them; both are eligible for safe retirement under [historical compatibility](REQUIREMENTS.md#invariants).
- **Attempt listing bound.** `listAttempts` (`src/db/queries.ts`) reads at most 1,000 attempts, relying on `max_physical_dispatches`; an inconsistent stored inventory beyond that would be read short. A lead for corruption hardening (USG-SIMP-01 review M01).
- **Expense read.** The only caller is Story Play's local `development-poc` inspection, under the `play prepare` grant profile; the shipped `game_runtime` role is not qualified for it.
- **Administration.** The allowance login cannot insert `usage_admin_action.attempt_id` or `incident_id`, so it cannot acknowledge or reconcile. With no free Admin connection for 2 s a write is reported unconfirmed although nothing was sent; resending is safe. Holding the allowance login's password still allows inserting any policy row, so it is for a trusted local host only.
- **Tests.** `test/fixtures/authority.ts` orders policy revisions as text and breaks from revision 10. A finance-lock expiry test depends on a 600 ms sleep and can flake on WSL2. Story Play unit fakes answer Usage's private SQL by its text, so they must follow any change to it.

Administration read, measured on one developer machine with synthetic history (2 attempts and 2 observations per operation, 2 account and 1 platform rule), PostgreSQL 18. Not a capacity claim.

| Operations | Account read (median) |
| --- | --- |
| 1,000 | 15–17 ms |
| 10,000 | 85 ms |
| 100,000 | 1.2 s (1.0 s on 17) |
| 300,000 | 3.1 s |
| 500,000 | `unavailable` at the 5 s limit |

The uncontended allowance write stayed at 6–9 ms up to 300,000. Request duration and connection use under sustained load are not measured.

## Scripts

| Script | Meaning |
| --- | --- |
| `build` / `typecheck` | `tsc` / `tsc --noEmit` |
| `test` | Offline unit tests in `build/test/unit`; never needs a database |
| `test:integration` | Native integration suite in `build/test/integration`, one file at a time |

## Native qualification

```text
USAGE_TEST_DISPOSABLE=1 USAGE_TEST_PG_MAJOR=<17|18> USAGE_TEST_ADMIN_URL=postgres://postgres:<pw>@127.0.0.1:<port>/postgres \
  pnpm --filter @offscreen/usage test:integration
```

It needs a separately authorized, owned, fresh loopback PostgreSQL (18 for development, 17 for compatibility) on its own port, plus `psql` and `bash`. The fixture refuses an ambient `DATABASE_URL`, URL options, role or database overrides, a non-`postgres` admin and any preexisting application or fixture role, and creates and removes only its own databases and roles. `USAGE_TEST_DISPOSABLE=1` is an operator assertion, not proof of ownership.

Evidence, not acceptance: G03 14/14 on PostgreSQL 17.11 and 18.7 (2026-12-05); ADM-D01 A 97/97 on 18.7 at `08c1ce878`; the dual-mode checkpoint (2026-12-09) passed scripted-lane-provision 10, custody 14 and live-bootstrap 2 on 18; USG-SIMP-01 passed the whole native suite, 129/129 including `financial-integrity` 4/4, on 18.7. G03 and G04 are not accepted. Nothing here claims an actual supplier charge, privacy or funded activation.
