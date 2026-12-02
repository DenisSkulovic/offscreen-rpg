# D04-E1-08 | ordered task cards

Proposed; predecessor D04-E1-07. All tasks serial within this Change. DEPTH=PATCH, exact target and ownership per CHANGE.md. Parent launches one bounded worker at a time; no discovery/re-architecture. Use selected implementation contracts and actual source anchors; new D04 paths are planned predecessors, not source at planning baseline. Each card ends with compact receipt.

## T01 | Implement permission and exact budget/manifest ports | PROPOSED

- Requires: D04-E1-07. Verified worktree and explicit commission.
- May write: `packages/domain/campaign-authority/test/fixture/authority.ts`.
- Must not write: other Changes, unlisted source/config, actual host integration, private user data or real provider path.
- Read: `work/changes/open/campaign-scene-authority/CONSTRUCTION.md §3`; `packages/domain/campaign-authority/FIXTURE.md §§1–3`; `packages/domain/campaign-authority/PHYSICAL.md §4`; `packages/domain/campaign-authority/test/fixture/schema.ts`.
- Algorithm: Current read/write and epoch checks, FOR UPDATE owner permission, sorted mounts/grants, immutable setup selection, explicit manifest and last budget lock; charge exactly once before fresh op insert; current read-only permission remains visible. Mutation of fixture authority only through same owner lock.
- Test/source gate: Source gate only: exact file/export and decided semantics review; no runtime claim. Final offline build/P01 and assigned native scenario remain downstream.
- Negative: Absent key/owner/read or write/ABA/capacity refusal, unchanged charge/no wake.
- Stop: any material mismatch, unsafe boundary or failed assigned proof; return exact file/symbol and evidence, no speculative workaround.
- Receipt: changed paths, commit/base, source postcondition, exact focused commands/counts if run (otherwise NOT RUN), remaining P02/P03/P05 obligations and stop reason.

## T02 | Implement durable exact original opening preparation | PROPOSED

- Requires: D04-E1-07; T01 source postcondition. Verified worktree and explicit commission.
- May write: `packages/domain/campaign-authority/test/fixture/opening.ts`.
- Must not write: other Changes, unlisted source/config, actual host integration, private user data or real provider path.
- Read: `work/changes/open/campaign-scene-authority/CONSTRUCTION.md §4`; `packages/domain/campaign-authority/FIXTURE.md §§1–2`; `packages/domain/campaign-authority/test/fixture/schema.ts`; `packages/domain/campaign-authority/test/fixture/membership.ts`.
- Algorithm: Prepare only exact original unassociated operation under locks, immutable receipt/genesis revisions once; compare existing verified tuple. Separate prepare callback, verify/install exact original root only in final admission callback. Enforce original IDs and row caps.
- Test/source gate: Source gate only: exact file/export and decided semantics review; no runtime claim. Final offline build/P01 and assigned native scenario remain downstream.
- Negative: No new IDs after restart, no root or notice on preparation, no blind repeat on unresolved outcome.
- Stop: any material mismatch, unsafe boundary or failed assigned proof; return exact file/symbol and evidence, no speculative workaround.
- Receipt: changed paths, commit/base, source postcondition, exact focused commands/counts if run (otherwise NOT RUN), remaining P02/P03/P05 obligations and stop reason.

## T03 | Implement admitted plan and stage reservation | PROPOSED

- Requires: D04-E1-07; T02 source postcondition. Verified worktree and explicit commission.
- May write: `packages/domain/campaign-authority/test/fixture/stage.ts`.
- Must not write: other Changes, unlisted source/config, actual host integration, private user data or real provider path.
- Read: `work/changes/open/campaign-scene-authority/CONSTRUCTION.md §4`; `packages/domain/campaign-authority/FIXTURE.md §2`; `packages/domain/campaign-authority/test/fixture/membership.ts`; `packages/domain/campaign-authority/test/fixture/schema.ts`.
- Algorithm: Select deterministic plan from exact stored offer/choice/source and effective policy; prevalidate locked source/plan before budget charge, reserve IDs once, create exact stage after op FK and verify same plan. No external effect.
- Test/source gate: Source gate only: exact file/export and decided semantics review; no runtime claim. Final offline build/P01 and assigned native scenario remain downstream.
- Negative: Wrong choice/crossed source or reference-only forbidden fact rejects before stage; no scenario flag substitution.
- Stop: any material mismatch, unsafe boundary or failed assigned proof; return exact file/symbol and evidence, no speculative workaround.
- Receipt: changed paths, commit/base, source postcondition, exact focused commands/counts if run (otherwise NOT RUN), remaining P02/P03/P05 obligations and stop reason.
