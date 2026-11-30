# IF-E1-16 | assigned proof boundaries

Source receipts for T04 are recorded below; SQL, native and funded qualification remain NOT RUN. Transferred from IF-E1-10: SR-M01, the historical replay fixture can still construct a settled replay record without the complete financial rows. The combined charged-failure replay proof belongs in this Change. Native PostgreSQL qualification for IF-E1-10 remains NOT RUN here. [OPERATOR-QUALIFICATION-CONSTRUCTION.md](../../../../open/inference-foundation/OPERATOR-QUALIFICATION-CONSTRUCTION.md) owns detailed discriminators; preserve actual SQL/native/funded gates. Source-only assigned checks by card:

- T01: Commands in §2, exact package scripts; native NOT RUN. Negative: No incompatible schema/tool/pin or Workflow import of Node package.
- T02: node --check fixture-db.mjs and sql-cases.mjs at exact paths in TASKS; actual SQL separately authorized. Negative: Every §3 SQL discriminator including no second permit or debit, no unsafe release or quota reset.
- T03: node --check native-cases.mjs, build inference closure and offline Workflow bundle per TASKS; native NOT RUN. Negative: Wrong/unbound Run no transport; replay and cancellation never duplicate charge, no success before settlement.
- T04: node --test tools/verification/suites/packages/inference/qualify.test.mjs; node --check each new .mjs fixture/runner; actual SQL/native/funded qualification NOT RUN. Negative: No PASS from missing receipt, ambiguous cleanup or source-only build.

Do not claim provider-free mocks prove SQL concurrency, exact native scheduling, external eligibility or physical role/key cutover. Independent readiness pending; no commission.

IR-H04/H05: [OPERATOR-QUALIFICATION-CONSTRUCTION §5](../../../../open/inference-foundation/OPERATOR-QUALIFICATION-CONSTRUCTION.md#5-corrective-proof-construction-ir-h04h05) freezes exact fixture-only historical plan consumption and atomic claim import/mode CAS, private compiled imports/factory ABI, direct dependencies and final offline import/composition check. T02 owns claim import, actual role/counter/rollback assertions, T03 owns native factory/bundle, T04 owns final closure after all source exists. SQL/native/funded proof NOT RUN; no production enablement.

## T04 source receipts (recorded 2026-11-30, base HEAD 65dcbca2a plus uncommitted T04 files)

Commands and true exit statuses:

- `node --check` on fixture-db.mjs, sql-cases.mjs, native-cases.mjs, qualify.mjs, qualify.test.mjs in tools/verification/suites/packages/inference: each exit 0.
- `node --test tools/verification/suites/packages/inference/qualify.test.mjs`: exit 0, 57 tests, 57 pass, 0 fail (an earlier run had 1 failure caused by a test-fake bug, `??` defaulting an intentionally missing receipt; fixed in the test, not in the runner).
- Final closure from repo root, `pnpm exec turbo run build --filter=@offscreen/db... --filter=@offscreen/temporal-runtime... --filter=@offscreen/agent-core... --filter=@offscreen/inference... --filter=@offscreen/inference-custody-cli... && node --test .../qualify.test.mjs`: exit 0; turbo 9 of 9 tasks successful; test 57 of 57 pass.

Observed source facts (offline):

- All four modules (fixture-db, sql-cases, native-cases, qualify) and the 22 compiled/package imports of the 5.2 table import and expose the named exports with the real function arities. An isolated child process (scrubbed env, throwing counters on child_process spawn family, fetch, pg Pool/Client connect, Temporal Connection/NativeConnection/Worker.create) recorded zero effects after importing the four modules and after constructing factories. qualify.mjs has exactly one `process.env` occurrence (the direct-run guard).
- Exact case ids: SQL migrations-roles, historical-import, composite-budgets, reservation-dispatch, settlement-claims, legacy-exclusion, sql-crash-deadline; native native-direct, native-read, native-unbound, native-replacement-replay, native-cancel.
- Inline Workflow instructions and model id in test/native/typed-inference.workflow.ts equal E1_RECIPE_REGISTRY byte-for-byte; inference and agent-core registries serialize identically.
- Runner (fake adapters only): parser negatives and admission refusals (dirty/mismatched SHA, symlink/non-directory/wrong-uid/bad-mode custody dir, non-loopback endpoint, dev-target refusal) run no case and acquire nothing; ceiling logic with fake clock stops launching groups and records unrun; group timeout fails; ambiguous SQL or native cleanup, setup failure, and a missing/invalid receipt are never PASS. A fake all-pass run yields PASS only to prove the logic, not a qualification claim.

Spec-table notes (not defects, recorded for exactness): executeManagedTransaction has real arity 4 (optional jitter); createDatabase arity 3 (optional observer); verifyIssuedGrantApproval takes one object input {grant,binding,route,target,now?}, not four positional parameters.

NOT RUN: actual SQL qualification (all seven groups), native qualification (five groups), funded/provider qualification, and the live wiring in qualify.mjs main (liveDeps: git/spawn adapters, createFixtureDb, createNativeFixture acquisition); that wiring is source-only and unexercised.

IF-E1-10 SR-M01 transfer, honest state: offline source now constructs the charged-failure and replay discriminators in sql-cases.mjs (T02) and the runner that would execute them, but nothing here executes them. The combined charged-failure replay proof that a settled replay record cannot exist without the complete financial rows requires the actual authorized SQL run; it is NOT RUN and SR-M01 is not discharged by this source proof. Independent readiness and owner acceptance remain pending.

## Coordinator closure battery (single run)

Source commits on `change/if-e1-16-joint-source-proof`: T01 `e0d00f5e1`, T02 `413ac66df`, T03 `65dcbca2a`, T04 working tree at battery time. One `&&` chain, no pipe masking, exit 0:

`turbo run build` for usage-policy, usage-custody, inference, agent-core, inference-custody-cli, story-engine, agent-worker, db-migrations, temporal-runtime and db (with `...`) → `pnpm --filter` test for usage-policy 35/35, usage-custody 155/155, inference 99/99, agent-core 43/43, inference-custody-cli 10/10, agent-worker 172/172 → `db-migrations check:history` and `check:schema` → explicit `node --test` of `dist/test/cross/openrouter-settlement.test.js` and `dist/test/cross/recovery-lookup.test.js` 3/3 → the exact §5.2 closure `turbo run build --filter=@offscreen/db... --filter=@offscreen/temporal-runtime... --filter=@offscreen/agent-core... --filter=@offscreen/inference... --filter=@offscreen/inference-custody-cli... && node --test tools/verification/suites/packages/inference/qualify.test.mjs` 57/57. Offline Workflow bundle of `typedInferenceMission` built with the real `bundleWorkflowCode` (8,255,625 bytes, scratchpad check, env scrubbed).

Not run and not passed: live SQL qualification (the seven SQL groups were never executed against Postgres), native Temporal qualification (five groups), SR-M01 charged-failure replay against real rows, the legacy mutator DB entries that need compiled story-engine/chamber fence modules, physical role/key cutover, paid preflight and funded activation. Known unexercised risk: the SQL harness and live wiring in `qualify.mjs` were never executed; expect first-run corrections. `raceCloseDispatch` is sequenced rather than barrier-concurrent; ten service-level legacy mutators are source-fence-only. Separately held obligations: owner commission of the live SQL/native runner, IF-E1 joint acceptance, funded-lane enablement.
