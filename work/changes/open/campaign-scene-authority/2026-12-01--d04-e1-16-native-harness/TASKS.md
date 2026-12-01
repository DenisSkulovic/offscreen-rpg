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
- Read: `work/changes/open/campaign-scene-authority/CONSTRUCTION.md §6`; `packages/db/src/migrate.ts`; `packages/domain/campaign-authority/FIXTURE.md §3`; `packages/domain/campaign-authority/test/native/target.mjs`.
- Algorithm: After guard apply exact migration journal and fixture DDL, verify catalog, retain lease; bounded four managed connections total, distinct scenario manifests/owners, no reset, 30s per schedule/20min group. Fixed groups explicit CLI; nonzero omitted/fail, track children/pools, close only owned resources, sanitized evidence. Native commands not run.
- Test/source gate: Source gate only: exact file/export and decided semantics review; no runtime claim. Final offline build/P01 and assigned native scenario remain downstream.
- Negative: No auto test/CI native invocation, no broad cleanup, target mismatch or missing scenario fails.
- Stop: any material mismatch, unsafe boundary or failed assigned proof; return exact file/symbol and evidence, no speculative workaround.
- Receipt: changed paths, commit/base, source postcondition, exact focused commands/counts if run (otherwise NOT RUN), remaining P02–P07 obligations and stop reason.

## T03 | Implement deterministic barrier and actual COMMIT ambiguity controls | PROPOSED

- Requires: D04-E1-05, D04-E1-15; T02 source postcondition. Verified worktree and explicit commission.
- May write: `packages/domain/campaign-authority/test/native/faults.mjs`, `packages/domain/campaign-authority/test/native/child.mjs`.
- Must not write: other Changes, unlisted source/config, actual host integration, private user data or real provider path.
- Read: `work/changes/open/campaign-scene-authority/CONSTRUCTION.md §6`; `packages/db/test/database.integration.ts`; `packages/db/src/transaction/attempt.ts`; `packages/domain/campaign-authority/test/fixture/origin.ts`.
- Algorithm: Controlled real managed clients, actual backend wait observation and parent IPC/reap; barrier before first common lock or after exact named write, throw inside tx for rollback. Test-only pg Pool connect Proxy one-shot exact COMMIT send+lost response or suppress before send+discard; classify actual commit-unknown, observe primary after locks. No production injection or arbitrary sleep ordering.
- Test/source gate: Source gate only: exact file/export and decided semantics review; no runtime claim. Final offline build/P01 and assigned native scenario remain downstream.
- Negative: No fake ACK-loss equivalence, no shared process patch, no retry/foreign child claim; restore wrapper and release bounded resources.
- Stop: any material mismatch, unsafe boundary or failed assigned proof; return exact file/symbol and evidence, no speculative workaround.
- Receipt: changed paths, commit/base, source postcondition, exact focused commands/counts if run (otherwise NOT RUN), remaining P02–P07 obligations and stop reason.
