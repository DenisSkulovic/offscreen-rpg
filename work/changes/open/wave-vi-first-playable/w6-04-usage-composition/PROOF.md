# W6-04 | Proof

Nothing here has been run yet; this is the plan. Native gates run on a disposable loopback PostgreSQL 18, through the existing `USAGE_TEST_*` fixture (it asserts operator ownership and an unset `DATABASE_URL`). No provider, network or paid call is involved; every send is the fixture's fake send.

| Gate | When | What it covers | Command or owner |
| --- | --- | --- | --- |
| G01 source | Before join | Usage and Entitlements build, typecheck and unit tests. Module graph and lint, including the T06 negatives. `tools/db-migrations` tests (baseline, journal, rolling guards) | `pnpm --filter @offscreen/usage test`; `pnpm --filter @offscreen/entitlements test`; `pnpm repo:module-graph:test`; `pnpm lint`; `pnpm --filter @offscreen/db-migrations test` |
| G02 native (T07) | Before join | The existing `custody` and `released-hold-recovery` suites pass unchanged, plus the cases below | `pnpm --filter @offscreen/usage test:integration` |
| G03 T0 lock-hold p99 | Group qualification | The real T0, with Stories and Story Play writes, against the canon M02 performance obligation | W6-11 (joint), using the T07 harness |

## G02 cases

**Handle and boundary:**
- A body that keeps `fin` and uses it after commit is refused.
- A handle passed to a different `tx` is refused.
- A forged handle (`Object.create`) is refused.
- No Usage row changes in any of these cases.

**Ambiguous commit** (commit proxy, `after-server`):
- `financeTransaction` returns `commitUnknown` while the row is committed.
- `claimPermit` returns `not_committed`.
- The fake send count stays 0.
- A readback with a new `financeTransaction` sees `dispatch_committed`, and a second `authorizeDispatch` is refused `not_reserved`.
- With `before-server` the result is the same `commitUnknown`; the readback then shows `reserved`.

**T2 permit:**
- Two concurrent composed T2 transactions on one attempt give exactly one `dispatchCommitted` and exactly one claimable permit.
- A claim inside the body, a second claim, and a claim after a rollback are all refused.
- The fake send count equals the number of consumed permits.

**Fresh dispatch authority:**
- **Revoked authority:** a `TrustedContext` revoked after T1 makes composed T2 fail with `authority_refused`, and the attempt stays `reserved`.
- **Policy drift:** a policy revision published between T1 and T2 makes it fail with `policy_drift` or `rule_headroom`.
- **Disabled lane:** a lane set to `disabled` by `configure_lane` between T1 and T2 makes it fail with `lane_not_synthetic`.

**Caller rollback in T2:** this is the transaction-level half of input erasure between T1 and T2. W6-07 owns the Story Play half.
- A composed T2 body runs `authorizeDispatch` successfully, then throws its own `content-erased` error.
- The transaction rolls back: the Usage attempt stays `reserved`, and no pending permit can be claimed.
- A later composed `releaseReserved` moves it to `released` with a `release_reserved` observation.

**Reserved-step recovery:**
- `releaseReserved` from `reserved` succeeds.
- From `dispatch_committed` or `uncertain` it is refused, and nothing changes.
- With a foreign Run it is refused `run_mismatch`.
- A replay after success is refused (the attempt is no longer `reserved`). It never releases twice.

**Run binding:**
- The first bind gives `bound`; the same Run gives `sameRun`; a different Run gives `run_conflict`.
- `reserveAttempt`, `authorizeDispatch` and `observeAttempt` with an unbound or different Run are refused.
- `admission_digest` is byte-identical before and after binding.
- A direct SQL update to a non-null binding is outside this proof: the runtime role has no DML (0001 ACL).

**Lock order and races:**
- A composed body that also locks a caller row, against a standalone operation, completes in both orders with no deadlock.
- A body blocked past 1 s on the finance lock is refused `transaction_failed` with no writes.
- Late transaction B (`observeAttempt`) racing `closeOperation` in both orders gives one booked charge. A conflicting second observation appends `amount_conflict`, not a charge.

**Clearance:**
- **Blocks:** `publicationClearance` blocks for an open operation, a `reserved`, `dispatch_committed` or `uncertain` attempt, an unacknowledged hold, an acknowledged hold whose lane has not resumed past its hold revision, and nonzero pending.
- **Clears:** after `closeOperation`, settlement, acknowledgement and lane resume it answers `cleared`; on the same rows `inspectOperation` reports no unresolved incident.

**Role:** every composed case runs as the disposable composition fixture role (T07 step 3). As `game_runtime` the composed transactions are refused, which confirms migration `0001` is unchanged.

**Sponsored allowance** (fixture: `create_account`, then `publish_policy` with `sponsored-lifetime` $X):
- Reservations within $X succeed. A reservation exceeding the remaining amount is refused `rule_headroom`.
- Lowering the rule below settled plus held refuses new reservations and leaves settlement unchanged.
- A held-unknown attempt keeps consuming the allowance.

**Payer and affordability:**
- `lockActorAndPayer` refuses zero, two and disabled accounts. Two concurrent bodies for one actor serialize on the actor advisory key before the payer row.
- `checkCombinedAffordability` refuses when the sum of the initialization and opening caps exceeds headroom, even though each fits alone.

**T0 lock-hold harness:**
- N concurrent clients (N = 1, 8, 32) each run a composed body of 30 statements.
- The harness records the hold from the start of the body to the commit acknowledgement, and prints p50 and p99.
- No threshold is asserted. It is evidence input for G03.

## Downstream ownership

| Owner | What it proves |
| --- | --- |
| W6-07 | The Story Play halves: input liveness at T1, the attempt-row cancellation and erasure check at T2, `recover-step` classification, and transaction B promotion. |
| W6-11 | Joint end-to-end and G03. |

C01, H01, H02 and funded activation stay held. Lane concurrency and OD-W6-10 are not in scope.

## Construction receipt, T01–T06 (2026-12-06; held for T07)

Source: `change/w6-04-usage-composition` at `5708ab0c2` (base `implementation/wave-vi-first-playable` `0ab0ed888`). **Not joined:** T02 adds the Run-binding columns. Their migration (T07) is generated only after Wave V's 0006/0007 reach main, so the Change joins together with T07.
- **G01 (partial): PASS.** `@offscreen/usage` unit 78/78; `@offscreen/entitlements` unit 102/102; `module-graph.test.mjs` 39/39. ESLint import restrictions were checked by hand: a foreign importer of `./composition` errors; `observeAttempt` outside `story-play/src/steps/settle.ts` errors.
- **G01 (expected failure):** the `db-migrations` rolling guard fails until T07.
- **Existing native suites:** 27/32 on disposable PostgreSQL 18 (standalone paths). The 5 failures are outside changed code: four assert the 2-migration history that main already outgrew, and one is a local `psql` shim limit.
- **NOT RUN (T07):** the composed G02 cases and the fixture role.
- **Independent diff review:** ACCEPT WITH DEFERRED, with no Critical or High findings. M1 (shared incident predicate) was fixed at `5708ab0c2`. Deferred:
  - L1: add a lint fixture test for the two import restrictions once `story-play` exists (W6-07).
  - L2: AuthN authority writers take only the actor advisory key and never wait on the finance lock. Record this in the Usage README at T07 closure.
  - L3: `authorizeDispatch` reveals the attempt state before `requireRun`. There is no financial effect.
  - L4: the DUR wording "checked by instanceof" should read "a private-field brand"; reconcile at closure.
  - Remove the retained `runTransaction` wrapper when `admin.ts` moves to `financeTransaction`.

