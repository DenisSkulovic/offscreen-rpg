# D04-E1-10 | ordered task cards

Proposed; predecessor D04-E1-07. All tasks serial within this Change. DEPTH=PATCH, exact target and ownership per CHANGE.md. Parent launches one bounded worker at a time; no discovery/re-architecture. Use selected implementation contracts and actual source anchors; new D04 paths are planned predecessors, not source at planning baseline. Each card ends with compact receipt.

## T01 | Implement exact evidence and terminal event storage | PROPOSED

- Requires: D04-E1-07. Verified worktree and explicit commission.
- May write: `packages/domain/campaign-authority/test/fixture/evidence.ts`.
- Must not write: other Changes, unlisted source/config, actual host integration, private user data or real provider path.
- Read: `work/changes/open/campaign-scene-authority/CONSTRUCTION.md §4`; `packages/domain/campaign-authority/FIXTURE.md §3`; `packages/domain/campaign-authority/CUSTODY.md §4.2–4.3`; `packages/domain/campaign-authority/test/fixture/schema.ts`.
- Algorithm: Persist immutable Start/Bind/Event canonical+digest, exact scope/subject/ordinal and terminal event FK; classify only selected authentic evidence, no caller-selected reason. Late bind stores exact observation only, no run or phase. Precheck event headroom.
- Test/source gate: Source gate only: exact file/export and decided semantics review; no runtime claim. Final offline build/P01 and assigned native scenario remain downstream.
- Negative: Forged/crossed event, second terminal or unsupported classification refuses; retained exact replay no version change.
- Stop: any material mismatch, unsafe boundary or failed assigned proof; return exact file/symbol and evidence, no speculative workaround.
- Receipt: changed paths, commit/base, source postcondition, exact focused commands/counts if run (otherwise NOT RUN), remaining P02/P06/P07 obligations and stop reason.

## T02 | Implement guarded phase transitions | PROPOSED

- Requires: D04-E1-07; T01 source postcondition. Verified worktree and explicit commission.
- May write: `packages/domain/campaign-authority/src/server/transitions.ts`.
- Must not write: other Changes, unlisted source/config, actual host integration, private user data or real provider path.
- Read: `work/changes/open/campaign-scene-authority/CONSTRUCTION.md §4`; `packages/domain/campaign-authority/CUSTODY.md §4.1`; `packages/domain/campaign-authority/CUSTODY.md §4.3`; `packages/domain/campaign-authority/src/server/rows.ts`.
- Algorithm: Implement reserveStart/bind/mark with exhaustive C/U/E matrix, exact replay before CAS, current rights/fence; mark and versions same tx. Pending invocation forbids safe held; valid classified uncertainty distinct. Terminal rejection only exact classified eligibility; never resurrection.
- Test/source gate: Source gate only: exact file/export and decided semantics review; no runtime claim. Final offline build/P01 and assigned native scenario remain downstream.
- Negative: Start/bind vs hold/terminal both orders; stale differing mark conflicts; late observation does not authorize work.
- Stop: any material mismatch, unsafe boundary or failed assigned proof; return exact file/symbol and evidence, no speculative workaround.
- Receipt: changed paths, commit/base, source postcondition, exact focused commands/counts if run (otherwise NOT RUN), remaining P02/P06/P07 obligations and stop reason.
