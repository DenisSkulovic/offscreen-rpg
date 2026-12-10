# W6-04 | Task queue

- **Base:** `main` `9ec1a05f4` for T01–T06; `implementation/wave-vi-first-playable` for T07. Recheck the head before dispatch.
- **State:** PLANNED, not commissioned. **Selected task:** none.
- **Contract owners:** [DUR §5–§8, §10](../../../../open/first-playable/durable-agent-execution/E2-CANDIDATE.md#5-usage-composition) and [CHANGE](ISSUE.md).
- **DAG:** T01 → T02 → T03 → T04 → T07. T05 can run at any time. T06 runs after T01.
- **Parallel:** T05 (Entitlements) and T06 (repository tooling) write paths disjoint from Usage and its `dist/`, so each may run in its own worktree beside T02–T04. T01–T04 and T07 share Usage `dist/` and run serially.
- **Shared locks:** the migration stream (T07) and `eslint.config.mjs` / `module-graph.mjs` (T06). Manifest dependency blocks belong to the custodian.

**Rules every Usage card keeps.** These are stated once here:
- A composed function either completes all of its own writes or makes none: every refusal happens before the first write, or throws Usage's `Rollback`. The caller decides whether to commit or throw.
- No composed function opens a transaction or takes the finance lock; it relies on `fin`.
- No network call, permit or log of permit state happens inside a body.

## T01 | `financeTransaction`, handle and subpath | PLANNER-READY

- **Requires:** the commission.
- **May write:**
  - `usage/src/composition/{finance.ts,index.ts}`;
  - the `runTransaction` and `runTransition` helpers in `src/{operations,settlement,dispatch}.ts`;
  - the `package.json` `exports` entry `./composition` → `./dist/src/composition/index.{js,d.ts}`;
  - `test/unit/finance.test.ts`.
- **Read:**
  - `src/operations.ts:219–239` and `src/settlement.ts:86–103` (classification);
  - `src/dispatch.ts:289–307`;
  - `src/db/queries.ts:28–40` (`lockFinance`);
  - [DUR §5](../../../../open/first-playable/durable-agent-execution/E2-CANDIDATE.md#5-usage-composition), the "Lock handle" bullet.
- **Algorithm:**
  1. `class FinanceLock { #tx; #state: 'active' | 'closed' | 'committed' }`. The constructor takes a module-private symbol, so no other module can build one. `assertActive(fin, tx)` throws `Error('FINANCE_HANDLE_REFUSED')` unless `fin instanceof FinanceLock && fin.#state === 'active' && fin.#tx === tx`.
  2. `financeTransaction<T>(db, body: (tx, fin) => Promise<T>): Promise<{status: 'committed', value: T} | Refusal | Conflict | CommitUnknown>` runs `db.transaction`:
     - `lockFinance(tx)` comes first;
     - `finished = true` is set after the body;
     - the state becomes `closed` in `finally` inside the callback, and `committed` only after `db.transaction` resolves.
  3. Classification is unchanged from the current helpers:
     - Usage `Rollback` gives its typed outcome;
     - a failure after the body gives `commitUnknown`;
     - a database code before the body ends gives `denied('transaction_failed')`;
     - any other caller error is rethrown after rollback.
  4. Move the `Rollback` class into `finance.ts`. The three existing helpers become calls to `financeTransaction` with the same result mapping, and the retired helpers are deleted. Every standalone operation keeps its exact current result union.
- **Test (unit, fake `db.transaction`):**
  - **Committed:** returns `{status: 'committed'}`.
  - **Failed commit:** a body resolves, then the commit rejects → `commitUnknown`.
  - **Typed refusal:** a body throws `Rollback` → the typed refusal.
  - **Caller error:** a body throws a plain caller error → rethrown.
  - **Handle reuse:**
    - the handle is refused after the body;
    - the handle is refused on a different `tx` object;
    - `Object.create(FinanceLock.prototype)` is refused.
- **Stop:** an existing unit or integration expectation changes meaning.

## T02 | Run binding | PLANNER-READY

- **Requires:** T01.
- **May write:** `src/db/tables.ts` (`usageOperation`), `src/composition/run.ts`, `test/unit/run-binding.test.ts`.
- **Read:**
  - `src/db/tables.ts:130–220`;
  - [DUR §6 "Binding"](../../../../open/first-playable/durable-agent-execution/E2-CANDIDATE.md#6-start-reconciliation-and-run-binding).
- **Algorithm:**
  - **Columns:** `run_binding_version smallint`, `run_namespace text`, `run_workflow_id text`, `run_id text`, `run_bound_at` ts. All are nullable.
  - **CHECK `usage_operation_run_binding_shape_check`:** either all five columns are null, or all are non-null with version `= 1` and each text field 1–256 bytes (`textBytes`).
  - **`bindRun(tx, fin, operationId, run)`** returns `bound | sameRun | denied('run_conflict' | 'operation_missing' | 'operation_closed')`:
    - it uses a conditional `UPDATE … WHERE id = $1 AND run_id IS NULL AND closed_to_new_at IS NULL`;
    - on zero rows it re-reads: the same Run gives `sameRun`, otherwise `run_conflict`.
    - `admission_digest` is never touched.
  - **`requireRun(tx, operationRow, run)`** returns `undefined` or `denied('run_unbound' | 'run_mismatch')`. T03 uses it.
- **Test:** the shape table, from `tables.test` style assertions on the CHECK name. Native behavior belongs to T07.
- **Stop:** none expected.

## T03 | Transaction-scoped cores and permit claim | PLANNER-READY

- **Requires:** T02.
- **May write:**
  - `src/{operations,dispatch,settlement}.ts`;
  - `src/composition/{operations.ts,index.ts}`;
  - `test/unit/permit.test.ts`.
- **Read:**
  - `operations.ts:467–553` (open), `:618–725` (reserve), `:735–791` (`releaseReservedAttempt`), `:793–870` (close), `:903` (inspect);
  - `dispatch.ts:543–708` (`authorizeDispatch`);
  - `settlement.ts:892–935` (`observeAttempt`).
- **Algorithm:**
  - **Split each operation.** Each exported operation becomes a parse step, then a core `(tx, fin, …)` that starts with `assertActive`, `sampleNow` and the current body unchanged. The standalone export is then `financeTransaction(db, (tx, fin) => core(tx, fin, …))`, mapped to its current union.
  - **Composition exports:** `openOperation`, `reserveAttempt`, `authorizeDispatch`, `observeAttempt`, `inspectOperation`, `closeOperation` and `releaseReserved`; re-export unchanged `consumePermit` and the `DispatchPermit` type (`dispatch.ts:70, 222`) and the input types `Admission`, `Quote`, `AttemptBinding`, `Observation`, `TrustedContext`, `TrustedEvidenceSource`, `TrustedClose`, `Correlation` and `EvidenceAuthentication`, under the same importer restriction (T06). Composed `authorizeDispatch` and `releaseReserved` **return** `denied(code)` for every refusal that occurs before their first write (today's `throw refuse(…)` at `dispatch.ts:577–598` and onward become returns in the core); database errors still propagate and abort the caller's transaction, leaving the step `reserved` for release. The standalone wrappers map the result to their current union. A unit case proves a composed refusal is returned, not thrown. No new permit behavior. `releaseReserved` locks the attempt row, requires `state = 'reserved'`, and calls the existing `releaseReservedAttempt`.
  - **Run argument.** `reserveAttempt`, `authorizeDispatch`, `observeAttempt` and `releaseReserved` take `run` and call `requireRun` after loading the operation. Standalone calls pass no `run` and keep today's behavior.
  - **Fresh dispatch authority.** Composed `authorizeDispatch` keeps every current check, in order, under the caller's `tx`:
    - `freshAuthority` through the caller's `TrustedContext`;
    - account, `laneEligible` and `currentRules`;
    - the operation, quote, binding and caller deadlines;
    - the `reserved → dispatch_committed` conditional update.

    It returns `{status: 'dispatchCommitted', pending}` instead of minting. `pending` is a module-private object holding the `PermitGrant` inputs and `fin`.
  - **`claimPermit(pending, signal)`** mints through the existing `productionVault.mint`, and only when all of these hold:
    - `pending.fin` is in state `committed`;
    - the claim is not yet spent;
    - the signal is not aborted.

    It answers `authorized`, `committedNoPermit('expired' | 'aborted')`, or `denied('not_committed' | 'already_claimed')`. The standalone `authorizeDispatch` uses the same claim after its own `financeTransaction`.
- **Test (unit):**
  - a claim inside the body → `not_committed`;
  - a claim after `commitUnknown` → `not_committed`;
  - a second claim → `already_claimed`;
  - the existing permit tests are unchanged.
- **Stop:** keeping any current standalone result requires changing a check order.

## T04 | Payer lock, combined affordability, clearance | PLANNER-READY

- **Requires:** T03.
- **May write:** `src/composition/{admission.ts,clearance.ts,index.ts}`, `test/unit/clearance.test.ts`.
- **Read:**
  - `operations.ts:409–465` (`checkRules`, `checkAccountAndLane`);
  - `operations.ts:872–901` (disposition);
  - `budgets.ts:65–110`;
  - [CONVERGENCE §2.2](../../../../open/first-playable/CONVERGENCE.md#22-launch-transaction-t0) step 2 and step 6;
  - [DUR §8](../../../../open/first-playable/durable-agent-execution/E2-CANDIDATE.md#8-outcomes-clearance-publication-and-retry), "Clearance".
- **Algorithm:**
  - **`lockActorAndPayer(tx, fin, actorId)`:**
    - first the actor root: `SELECT pg_advisory_xact_lock(hashtextextended('actor:' || $1, 0))`, the key already used by the Usage authority fixture (`test/fixtures/authority.ts:180–200`). Usage cannot row-lock the AuthN user; any future AuthN authority writer must take the same advisory key (recorded in the Usage README at closure);
    - then the payer: `SELECT … FROM usage_account WHERE owner_user_id = $1 FOR SHARE`;
    - exactly one row that is `enabled` gives `{accountId, revision}`;
    - none, several or disabled gives `denied('account_unavailable')`.
  - **`checkCombinedAffordability(tx, fin, facts, capsMicrousd[])`:** `checkRules(tx, facts, sum(caps), now)`. It writes nothing.
  - **`publicationClearance(tx, fin, operationId)`** returns `cleared` or `blocked(reason)`. Reasons, in order:
    - `operation_open` (`closed_to_new_at` is null);
    - any attempt in `reserved`, `dispatch_committed` or `uncertain`;
    - `open_incident`: a `listIncidents` row (`queries.ts:441`) that is unresolved by **exactly** `inspectOperation`'s predicate (`operations.ts:940–946`): unresolved when `!acknowledged || lane.lastResumeRevision <= holdLaneRevision`. Extract that predicate into one shared function used by both; do not restate it;
    - `pendingMicrousd ≠ 0` from `readTotals`.

    `disposition === 'settled'` alone is never used.
- **Test:** a unit table over clearance facts, one blocked case per reason plus `cleared`. An acknowledged incident whose lane has not resumed past its hold revision stays `open_incident`; after the lane resumes it clears. `inspectOperation` and `publicationClearance` agree on every row of the table.
- **Stop:** none expected.

## T05 | Entitlements sponsored predicate | PLANNER-READY

- **Requires:** the commission. Independent of T01–T04.
- **May write:** `entitlements/src/sponsorship.ts`, `src/index.ts` (export), `test/unit/sponsorship.test.ts`, and the `CONTRACT.md` row.
- **Read:**
  - `policy.ts:98` (`fundingModeSchema`) and `:248–264`;
  - [DUR §10](../../../../open/first-playable/durable-agent-execution/E2-CANDIDATE.md#10-funding-and-the-scripted-environment), "Sponsored product allowance".
- **Algorithm:** `admitSponsoredFunding({effective: EffectiveUsagePolicy, accountRules: readonly {key, window: {kind}, selector?}[]})`.
  - It is pure and imports nothing from Usage.
  - It answers `admitted` only when `effective.fundingMode === 'sponsored'` and exactly one rule has key `sponsored-lifetime`, window `lifetime` and no selector.
  - Otherwise it answers `denied('funding_mode_not_sponsored' | 'sponsored_rule_missing' | 'sponsored_rule_ambiguous')`.
- **Test:** each branch. The interface-leaf lint still passes.
- **Stop:** none expected.

## T06 | Import boundary | PLANNER-READY

- **Requires:** T01, because the subpath must exist.
- **May write:** `eslint.config.mjs`, `scripts/repo-tools/module-graph.{mjs,test.mjs}`.
- **Read:**
  - `eslint.config.mjs:195–290` (`no-restricted-imports` blocks);
  - `module-graph.mjs:955–980` (the DB subpath check pattern);
  - `module-graph.test.mjs:990–1005`.
- **Algorithm:**
  - **ESLint:**
    - every `**/*.ts` outside `packages/domain/story-play/**` restricts `@offscreen/usage/composition`;
    - `packages/domain/story-play/src/**` except `src/steps/settle.ts` restricts `importNames: ['observeAttempt']`.
  - **Module graph:** `RESTRICTED_SUBPATH_IMPORTERS = { '@offscreen/usage/composition': new Set(['@offscreen/story-play', '@offscreen/usage']) }`. Any other owner raises `forbidden-restricted-subpath`.
  - **Tests:** a module-graph fixture case per rule (allowed importer and refused importer).
- **Stop:** the module graph cannot attribute a test-only import. Allow Usage's own tests explicitly; never widen to all packages.

## T07 | Migration and native composition suite | PLANNER-READY at its base

- **Requires:**
  - T01–T04;
  - `implementation/wave-vi-first-playable` exists with Wave V merged;
  - the migration stream is free;
  - disposable PostgreSQL 18 (commissioned resource).
- **May write:**
  - one generated migration and its snapshot or journal under `packages/foundation/db/migrations`;
  - `tools/db-migrations/test/fixtures/schema-baseline.json`;
  - `usage/test/integration/composition.integration.ts`;
  - `usage/test/fixtures/**` (additions only).
- **Read:**
  - Wave V README "Shared exclusive writers" (migration recipe);
  - `test/fixtures/postgres.ts:78–120` and `commit-proxy.ts:1–20`;
  - `custody.integration.ts:1477` (competing authorizers pattern);
  - [PROOF](VERIFICATION.md) G02.
- **Algorithm:**
  1. Merge the integration head.
  2. Run `pnpm --filter @offscreen/db-migrations generate`. The result adds only the T02 columns and CHECK.
  3. Add a disposable composition fixture role in `test/fixtures/**` following the existing fixture-role pattern (`postgres.ts:78–120`): exactly the Story Play runtime grants plus the narrow Usage custody grants the composed transactions need. Migration `0001`, its ACL assertion and canon L43 stay unchanged.
  4. Write the G02 cases, run as that role.
- **Test:** `USAGE_TEST_DISPOSABLE=1 USAGE_TEST_PG_MAJOR=18 USAGE_TEST_ADMIN_URL=… pnpm --filter @offscreen/usage test:integration`.
- **Stop:** the generated SQL contains anything beyond the T02 delta.
