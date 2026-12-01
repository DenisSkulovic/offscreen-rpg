# D04-E1-16 | ordered task cards

Proposed; predecessor D04-E1-05, D04-E1-15. All tasks serial within this Change. DEPTH=PATCH, exact target and ownership per CHANGE.md. Parent launches one bounded worker at a time; no discovery/re-architecture. Use selected implementation contracts and actual source anchors; new D04 paths are planned predecessors, not source at planning baseline. Each card ends with compact receipt.

## T01 | Implement explicit manifest and exclusive target guard | PROPOSED

- Requires: D04-E1-05, D04-E1-15. Verified worktree and explicit commission.
- May write: `packages/domain/campaign-authority/test/native/target.mjs`.
- Must not write: other Changes, unlisted source/config, actual host integration, private user data or real provider path.
- Read: `work/changes/open/campaign-scene-authority/CONSTRUCTION.md §6`; `packages/db/src/config.ts`; `packages/db/package.json`; `packages/domain/campaign-authority/QUALIFICATION.md §5`.
- Algorithm: Validate owner-owned protected manifest, exact source/build/group/nonce/system/db/role/URL and actual DB identity/role/freshness before mutation; fixed loopback and dedicated authorization, one session advisory lease, reject ambiguity, unsafe role or other borrowers. Never create/drop target or role. No generic DB URL.
- Test/source gate: Source gate only: exact file/export and decided semantics review; no runtime claim. Final offline build/P01 and assigned native scenario remain downstream.
- Negative: Wrong target/role/group/manifest, shared/used DB, lost lease or missing authority refuses before migration.
- Stop: any material mismatch, unsafe boundary or failed assigned proof; return exact file/symbol and evidence, no speculative workaround.
- Receipt: changed paths, commit/base, source postcondition, exact focused commands/counts if run (otherwise NOT RUN), remaining P02–P07 obligations and stop reason.

## T02 | Implement native setup and group runner | PROPOSED

- Requires: D04-E1-05, D04-E1-15; T01 source postcondition. Verified worktree and explicit commission.
- May write: `packages/domain/campaign-authority/test/native/database.mjs`, `packages/domain/campaign-authority/test/native/run.mjs`.
- Must not write: other Changes, unlisted source/config, actual host integration, private user data or real provider path.
- Read: `work/changes/open/campaign-scene-authority/CONSTRUCTION.md §§6/6.1`; `packages/db/src/migrate.ts::applyMigrations`; `packages/db/src/migrations/applied-ledger.ts::assertAppliedPrefix`; `packages/domain/campaign-authority/FIXTURE.md §3`; `packages/domain/campaign-authority/test/native/target.mjs`.
- Algorithm: After guard run §6.1 prefix-to-full populated upgrade on admission target and separate A01-fresh full install on publication/custody targets; actual applyMigrations, exact prefix folder and legacy user/story/passage/outbox sentinel SQL selected there, ledger/row/catalog and rerun no-op proof. Install fixture DDL only after setup receipts. Retain lease, <=4 managed connections total, distinct scenario owners, no reset, 30s/schedule and 20min/group. Fixed groups explicit CLI; nonzero omitted/fail, sanitized receipt and actual cleanup custody. Native not run.
- Test/source gate: Source gate only: exact file/export and decided semantics review; no runtime claim. Final offline build/P01 and assigned native scenario remain downstream.
- Negative: Wrong target/receipt/prefix/sentinel, modified old ledger or row, missing fresh vs upgrade receipt, duplicate applied entry or unsafe reuse refuses; no auto test/CI native invocation, no broad cleanup.
- Stop: any material mismatch, unsafe boundary or failed assigned proof; return exact file/symbol and evidence, no speculative workaround.
- Receipt: changed paths, commit/base, source postcondition, exact focused commands/counts if run (otherwise NOT RUN), remaining P02–P07 obligations and stop reason.

## T03 | Implement deterministic barrier and actual COMMIT ambiguity controls | PROPOSED

- Requires: D04-E1-05, D04-E1-15; T02 source postcondition. Verified worktree and explicit commission.
- May write: `packages/domain/campaign-authority/test/native/faults.mjs`, `packages/domain/campaign-authority/test/native/child.mjs`, `packages/domain/campaign-authority/test/native/faults.test.mjs`.
- Must not write: other Changes, unlisted source/config, actual host integration, private user data or real provider path.
- Read: `work/changes/open/campaign-scene-authority/CONSTRUCTION.md §§6.2–6.3`; `packages/db/test/database.integration.ts::createSettlementRuntime`; `packages/db/src/transaction/attempt.ts::runOneAttempt`; `packages/db/src/connection/admission.ts` (discard release); `packages/domain/campaign-authority/test/fixture/origin.ts`.
- Algorithm: Implement exact test-local real pg PoolClient interception, full SQL signature/parameter scope/txRole/occurrence table derived from joined 15 actual writers, §6.2 controller and closed IPC frames; before owner-lock, after actual write, read-only selector ACK barrier, rollback-after, actual before/after COMMIT ambiguity, exact hit/forward/rollback/discard counts. Real waiter/blocker PID proof, final actual SQL clock observed, no timeout substitution. Bound one child action and actual exit/reap; restore original connect only after owned close. §6.3 every selected physical write mapped; stop if actual signature incompatible. No production fault switch.
- Test/source gate: `node --test packages/domain/campaign-authority/test/native/faults.test.mjs` from root; offline fake-client/IPC matcher tests only as §6.2. Exact source/export/point map and focused diff; real PG/COMMIT/clock evidence remains native 18–20 NOT RUN.
- Negative: Wrong txRole/scope/query shape, missing/duplicate hit or release, unexpected forwarding, fake ACK/rollback or cross-child claim fails; never silently skip named write, patch production, or claim native from unit test.
- Stop: any material mismatch, unsafe boundary or failed assigned proof; return exact file/symbol and evidence, no speculative workaround.
- Receipt: changed paths, commit/base, source postcondition, exact focused commands/counts if run (otherwise NOT RUN), remaining P02–P07 obligations and stop reason.
