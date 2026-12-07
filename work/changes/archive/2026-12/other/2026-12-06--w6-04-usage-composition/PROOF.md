# W6-04 | Proof

Native gates run on a disposable loopback PostgreSQL 18, through the existing `USAGE_TEST_*` fixture (it asserts operator ownership and an unset `DATABASE_URL`). Each composition scenario provisions its own database and fixture roles inside that one server, runs serially, and disposes of them on exit (`G02_ONLY=<regex>` runs a subset). The single E1 lane is single-flight, so no scenario may depend on another scenario's settled charges, policies or incidents. No provider, network or paid call is involved; every send is the fixture's fake send.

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
- **Policy drift:** a policy revision published between T1 and T2 makes it fail with `authority_drift` (the composed vector check); `policy_drift` and `rule_headroom` are the Usage-level refusals of the same transition. A reservation-time `rule_headroom` is not reachable by publishing a policy, because the vector check refuses first, and the operation's own hold is already counted at reservation. The monetary arithmetic is proven at admission and by `checkCombinedAffordability`.
- **Disabled lane:** a lane set to `disabled` by `configure_lane` between T1 and T2 makes it fail with `lane_not_synthetic`.

**Caller rollback in T2:** this is the transaction-level half of input erasure between T1 and T2. W6-07 owns the Story Play half.
- A composed T2 body runs `authorizeDispatch` successfully, then throws its own `content-erased` error.
- The transaction rolls back: the Usage attempt stays `reserved`, and no pending permit can be claimed.
- A later composed `releaseReserved` moves it to `released` with a `release_reserved` observation.

**Reserved-step recovery:**
- `releaseReserved` from `reserved` succeeds.
- From `dispatch_committed` or `uncertain` it is refused, and nothing changes.
- With a foreign Run it is refused `run_mismatch`.
- Uncertain is reached only through a real fake-sent dispatch followed by valid non-final `uncertain` evidence.
- A replay after success is refused (the attempt is no longer `reserved`). It never releases twice.

**Run binding:**
- The first bind gives `bound`; the same Run gives `sameRun`; a different Run gives `run_conflict`.
- `reserveAttempt`, `authorizeDispatch` and `observeAttempt` with an unbound or different Run are refused.
- `admission_digest` is byte-identical before and after binding.
- A direct SQL update to a non-null binding is outside this proof: the runtime role has no DML (0001 ACL).

**Lock order and races:**
- A composed body that also locks a caller row, against a standalone operation, completes in both orders with no deadlock.
- A body blocked past 1 s on the finance lock is refused `transaction_failed` with no writes.
- `observeAttempt` and `closeOperation` run in each acquisition order, held in that order by a gate until the second is seen waiting in PostgreSQL. Both give exactly one booked charge of 100 micro-USD, a closed operation and nothing pending. A conflicting second amount keeps the booked charge, adds the disagreeing evidence and one held `conflict` observation (`amount_conflict`).

**Clearance:**
- **Blocks (native):** `publicationClearance` returns `operation_open` for an open operation and `attempt_in_flight` for a closed operation whose dispatched attempt is `dispatch_committed` or `uncertain` (dispatch first: closing releases an unsent reserved attempt). An overrun hold blocks as `open_incident` until acknowledged and the lane has resumed past its hold revision.
- **Pure table only (`clearance.test.ts`):** a closed operation with a reserved attempt, and `pending_nonzero` with no attempt in flight, are not reachable through public transitions. `amount_conflict` is not acknowledgeable and is not used as an acknowledgeable incident.
- **Clears:** after `closeOperation`, settlement, acknowledgement and lane resume it answers `cleared`; on the same rows `inspectOperation` reports no unresolved incident.

**Role:** every composed case runs as the disposable composition fixture role (T07 step 3). As `game_runtime` the composed transactions are refused, which confirms migration `0001` is unchanged.

**Sponsored allowance** (fixture: `create_account`, then `publish_policy` with `sponsored-lifetime` $X):
- Admission is checked on the whole operation cap: an operation within $X opens; one above it is refused `rule_headroom`.
- After a real settled charge of 100000 micro-USD and a close, lowering the rule to 50000 refuses new positive-cap admission with `rule_headroom` and leaves the booked charge and observations unchanged.
- A held-unknown (`uncertain`) reservation of 800000 against a 1000000 allowance keeps 800000 pending after close. An additional 200000 is affordable, 200001 is not, and same-lane admission is refused `unresolved_effect` (single-flight precedes the money check).

**Payer and affordability:**
- `lockActorAndPayer` refuses zero, two and disabled accounts, using the account owner's user id (not the actor id). Two concurrent bodies serialize on the actor advisory key before the payer row.
- PostgreSQL requires UPDATE on at least one column for any `FOR SHARE`. The disposable composition role gets `UPDATE(created_at)` on `usage_account` for that reason only. This is not evidence that the production role is safe: its provisioning, with this prerequisite, belongs to the funded-activation role gate.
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

## Receipt (2026-12-07)

Source: `change/w6-04-usage-composition` at `23381d547` plus the lint cleanup (see git), merged with `implementation/wave-vi-first-playable` at `e77e45cee`. The migration `0008_lying_union_jack` follows the target's `0007`; no renumbering.
- **G02 native: PASS.** `pnpm --filter @offscreen/usage test:integration` on a disposable PostgreSQL 18.7 (loopback, tmpfs data directory), `DATABASE_URL` unset: 63/63 pass, 0 skipped. That is `composition` (30 isolated scenarios), `custody` and `released-hold-recovery` unchanged except for the migration-history assertions. The process exits, and each scenario's database and roles are removed.
- **G01:** `@offscreen/usage` unit 78/78 and typecheck; `@offscreen/entitlements` unit 102/102; `module-graph.test.mjs` 39/39; `@offscreen/db-migrations` 11/11 (after rebuilding `dist`). Repository-wide `pnpm lint` fails on 2235 existing findings; the files this Change touches are clean except two findings in `custody.integration.ts` that exist on the target (`Observation` import, `_why`).
- **Independent diff review (T07 and the test restructuring, fresh context, read-only):** ACCEPT WITH CORRECTIONS, no Critical. H1 (the lock-order case could not detect a deadlock) and M1–M5 (stale `caught`, exact `authority_drift`, exact replay refusal plus one `release_reserved` observation, positive affordability control, an `opened` check) are fixed and G02 re-ran 63/63. Recorded, not fixed:
  - M6: a weak duplicate `inspectOperation` assertion in the first clearance case (the second asserts `held === false`).
  - M7: the `game_runtime` refusal asserts `transaction_failed`, not the SQLSTATE; the custody ACL cases cover zero privilege.
  - L1: one uncertain-clearance case reaches `uncertain` through an invalid amount.
  - L2: the actor-key case proves serialization against a raw advisory lock, not the payer row.
  - L3: the composition role copies `game_runtime` grants without asserting a non-empty set, and a failure inside role creation can leave the role behind (it fails loudly).
  - L4: migration 0008's CHECK is not `NOT VALID` plus `VALIDATE`; acceptable on the small preproduction table, to be revisited with funded activation.
- **Earlier review (T01–T06) at `5708ab0c2`:** ACCEPT WITH DEFERRED.
  - L1: add a lint fixture test for the two import restrictions once `story-play` exists (W6-07).
  - L2: AuthN authority writers take only the actor advisory key and never wait on the finance lock. Record this in the Usage README at closure.
  - L3: `authorizeDispatch` reveals the attempt state before `requireRun`. There is no financial effect.
  - L4: the DUR wording "checked by instanceof" should read "a private-field brand"; reconcile at closure.
  - Remove the retained `runTransaction` wrapper when `admin.ts` moves to `financeTransaction`.
