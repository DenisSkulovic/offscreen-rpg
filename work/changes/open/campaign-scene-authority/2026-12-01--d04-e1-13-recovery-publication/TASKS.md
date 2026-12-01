# D04-E1-13 | ordered task cards

Proposed; predecessor D04-E1-09, D04-E1-10, D04-E1-12. All tasks serial within this Change. DEPTH=PATCH, exact target and ownership per CHANGE.md. Parent launches one bounded worker at a time; no discovery/re-architecture. Use selected implementation contracts and actual source anchors; new D04 paths are planned predecessors, not source at planning baseline. Each card ends with compact receipt.

## T01 | Implement exact two-slot recovery persistence | PROPOSED

- Requires: D04-E1-09, D04-E1-10, D04-E1-12. Verified worktree and explicit commission.
- May write: `packages/domain/campaign-authority/test/fixture/recovery.ts`.
- Must not write: other Changes, unlisted source/config, actual host integration, private user data or real provider path.
- Read: `work/changes/open/campaign-scene-authority/CONSTRUCTION.md §4`; `packages/domain/campaign-authority/CUSTODY.md §4.4`; `packages/domain/campaign-authority/test/fixture/origin.ts`; `packages/domain/campaign-authority/test/fixture/schema.ts`.
- Algorithm: Store exact reserve/retire/consume commitments in two slots, exact reaped host/subject/purpose/generation and primary state; preserve original retirement record when gen2 reserved. No third slot, time-only replacement or automatic cleanup.
- Test/source gate: Source gate only: exact file/export and decided semantics review; no runtime claim. Final offline build/P01 and assigned native scenario remain downstream.
- Negative: Crossed permitF/host/subject, alive child or lost parent evidence remains held.
- Stop: any material mismatch, unsafe boundary or failed assigned proof; return exact file/symbol and evidence, no speculative workaround.
- Receipt: changed paths, commit/base, source postcondition, exact focused commands/counts if run (otherwise NOT RUN), remaining P04/P06/P07 obligations and stop reason.

## T02 | Implement recovery authorization and one-use capability | PROPOSED

- Requires: D04-E1-09, D04-E1-10, D04-E1-12; T01 source postcondition. Verified worktree and explicit commission.
- May write: `packages/domain/campaign-authority/src/server/recovery.ts`, `packages/domain/campaign-authority/src/server/opening-driver.ts`.
- Must not write: other Changes, unlisted source/config, actual host integration, private user data or real provider path.
- Read: `work/changes/open/campaign-scene-authority/CONSTRUCTION.md §4.1`; `packages/domain/campaign-authority/CUSTODY.md §4.1/4.4`; `packages/domain/campaign-authority/src/server/result.ts::preparePublicationLocked`; `packages/domain/campaign-authority/test/fixture/recovery.ts`; `packages/domain/campaign-authority/src/server/transactions.ts`.
- Algorithm: Separate recovery-only opening-admit and publication preparation/final paths per §4.1; register exact host, reserve <=30s clipped expiry, issue local token after confirmed commit only. WeakMap state claim synchronous before prep, exact live reserved permit/subject/version/purpose/host/current original C and actual SQL/monotonic fence before and after caller-transaction helper. Unknown prep locks/observes exact original row before repeat/final; no reallocation or token reconstruction. Prep leaves reserved token unconsumed; final burn before acquire, exact consume/retirement and gen2 after actual reaped exit. Opening recovery verifies original retained prep only, no new prep. Wire closed private `prepareRecoveryPublication` and `admitOpeningRecovery`; do not edit result.ts or expose public mode.
- Test/source gate: Source gate only: exact file/export and decided semantics review; no runtime claim. Final offline build/P01 and assigned native scenario remain downstream.
- Negative: Crossed/expired/revoked permit or prep/final concurrency refuses; unknown prep does not authorize repeat/final without primary exact observation; no prep consumption, no token from restart/observation, no new opening prep after hold.
- Stop: any material mismatch, unsafe boundary or failed assigned proof; return exact file/symbol and evidence, no speculative workaround.
- Receipt: changed paths, commit/base, source postcondition, exact focused commands/counts if run (otherwise NOT RUN), remaining P04/P06/P07 obligations and stop reason.

## T03 | Implement exact normal/recovery publish and historical receipt | PROPOSED

- Requires: D04-E1-09, D04-E1-10, D04-E1-12; T02 source postcondition. Verified worktree and explicit commission.
- May write: `packages/domain/campaign-authority/src/server/publication.ts`.
- Must not write: other Changes, unlisted source/config, actual host integration, private user data or real provider path.
- Read: `work/changes/open/campaign-scene-authority/CONSTRUCTION.md §4/4.1`; `packages/domain/campaign-authority/CUSTODY.md §4.1–4.4`; `packages/domain/campaign-authority/PHYSICAL.md §§3–4`; `packages/domain/campaign-authority/test/fixture/adoption.ts`; `packages/domain/campaign-authority/src/server/recovery.ts`.
- Algorithm: Authentic origin and captured disclosure before exact prior result replay. Fresh active/result-ready current captured V/G/epoch, ordinary U or distinct recovery permit with exact retained Prepared from §4.1; no final while prep in-flight/unresolved. Same tx adopt selected exact passage, allocate offer/choice UUIDs once, insert scene then operation published/head+active/version, consume permit if applicable and final SQL+monotonic fence after all writes. Prior published receipt no write, no new permit/frontier. Final local capability burned before acquire, rollback leaves reserved durable slot.
- Test/source gate: Source gate only: exact file/export and decided semantics review; no runtime claim. Final offline build/P01 and assigned native scenario remain downstream.
- Negative: Rollback at every write no partial canon, wrong selected handle/root/title fails; normal after terminal denied; unknown ACK no reallocation; no final consume without exact recovery preparation/authorized live original slot.
- Stop: any material mismatch, unsafe boundary or failed assigned proof; return exact file/symbol and evidence, no speculative workaround.
- Receipt: changed paths, commit/base, source postcondition, exact focused commands/counts if run (otherwise NOT RUN), remaining P04/P06/P07 obligations and stop reason.
