# D04-E1-06 | ordered task cards

Proposed; predecessor D04-E1-03, D04-E1-04. All tasks serial within this Change. DEPTH=PATCH, exact target and ownership per CHANGE.md. Parent launches one bounded worker at a time; no discovery/re-architecture. Use selected implementation contracts and actual source anchors; new D04 paths are planned predecessors, not source at planning baseline. Each card ends with compact receipt.

## T01 | Declare closed authority port and exact transaction context | PROPOSED

- Requires: D04-E1-03, D04-E1-04. Verified worktree and explicit commission.
- May write: `packages/domain/campaign-authority/src/server/ports.ts`.
- Must not write: other Changes, unlisted source/config, actual host integration, private user data or real provider path.
- Read: `work/changes/open/campaign-scene-authority/CONSTRUCTION.md §3`; `packages/domain/campaign-authority/FIXTURE.md §3`; `packages/domain/campaign-authority/CUSTODY.md §4.1`; `packages/db/src/transaction/types.ts`.
- Algorithm: Define Actor/Origin, Deadline, Permission, Binding, ReadSelection, AdmissionContext/ActionContext, named ComponentPorts methods and exact tx-context binding. Core owns decision, ports return typed immutable subjects; no public permission flags or generic write.
- Test/source gate: Source gate only: exact file/export and decided semantics review; no runtime claim. Final offline build/P01 and assigned native scenario remain downstream.
- Negative: Shape-compatible tx or forged actor/role cannot create authority.
- Stop: any material mismatch, unsafe boundary or failed assigned proof; return exact file/symbol and evidence, no speculative workaround.
- Receipt: changed paths, commit/base, source postcondition, exact focused commands/counts if run (otherwise NOT RUN), remaining P02/P03/P06/P07 obligations and stop reason.

## T02 | Implement managed transactions and lock acquisition | PROPOSED

- Requires: D04-E1-03, D04-E1-04; T01 source postcondition. Verified worktree and explicit commission.
- May write: `packages/domain/campaign-authority/src/server/transactions.ts`, `packages/domain/campaign-authority/src/server/locks.ts`.
- Must not write: other Changes, unlisted source/config, actual host integration, private user data or real provider path.
- Read: `work/changes/open/campaign-scene-authority/CONSTRUCTION.md §3`; `packages/domain/campaign-authority/PHYSICAL.md §4`; `packages/db/src/database.ts`; `packages/db/src/transaction/policy.ts`; `packages/db/src/transaction/attempt.ts`.
- Algorithm: Use existing managed RC writer/RR readonly no retry, clipped positive bounds. Exact owner→campaign→operation→sorted mount/custody→budget; owner/op unassociated path separate. Opaque contexts exact tx/subject/action and invalidated finally. SQL clock_timestamp checks after locks and final writes.
- Test/source gate: Source gate only: exact file/export and decided semantics review; no runtime claim. Final offline build/P01 and assigned native scenario remain downstream.
- Negative: No expired callback authorization, no raw pool or nested tx, no lock order inversion.
- Stop: any material mismatch, unsafe boundary or failed assigned proof; return exact file/symbol and evidence, no speculative workaround.
- Receipt: changed paths, commit/base, source postcondition, exact focused commands/counts if run (otherwise NOT RUN), remaining P02/P03/P06/P07 obligations and stop reason.

## T03 | Implement strict row readers and transition CAS primitives | PROPOSED

- Requires: D04-E1-03, D04-E1-04; T02 source postcondition. Verified worktree and explicit commission.
- May write: `packages/domain/campaign-authority/src/server/rows.ts`.
- Must not write: other Changes, unlisted source/config, actual host integration, private user data or real provider path.
- Read: `work/changes/open/campaign-scene-authority/CONSTRUCTION.md §3`; `packages/domain/campaign-authority/PHYSICAL.md §§3–4`; `packages/domain/campaign-authority/CUSTODY.md §4.3`; `packages/db/src/transaction/concurrency.ts`.
- Algorithm: Decode and revalidate actual row shape/identity/digests; scoped lookups, exact expected version/phase/capture and affected=1 updates. Distinguish missing/forbidden/corrupt; no automatic commit retry. Read helper never wakes.
- Test/source gate: Source gate only: exact file/export and decided semantics review; no runtime claim. Final offline build/P01 and assigned native scenario remain downstream.
- Negative: Unknown or corrupt not changed-key; wrong owner/phase or stale CAS leaves state untouched.
- Stop: any material mismatch, unsafe boundary or failed assigned proof; return exact file/symbol and evidence, no speculative workaround.
- Receipt: changed paths, commit/base, source postcondition, exact focused commands/counts if run (otherwise NOT RUN), remaining P02/P03/P06/P07 obligations and stop reason.
