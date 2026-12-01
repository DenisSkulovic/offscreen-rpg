# D04-E1-19 | ordered task cards

Proposed; predecessor D04-E1-16, D04-E1-17. All tasks serial within this Change. DEPTH=PATCH, exact target and ownership per CHANGE.md. Parent launches one bounded worker at a time; no discovery/re-architecture. Use selected implementation contracts and actual source anchors; new D04 paths are planned predecessors, not source at planning baseline. Each card ends with compact receipt.

## T01 | Implement same-transaction and recovery publication schedules | PROPOSED

- Requires: D04-E1-16, D04-E1-17. Verified worktree and explicit commission.
- May write: `packages/domain/campaign-authority/test/native/publication.mjs`.
- Must not write: other Changes, unlisted source/config, actual host integration, private user data or real provider path.
- Read: `work/changes/open/campaign-scene-authority/CONSTRUCTION.md §6`; `work/changes/open/campaign-scene-authority/PROOF.md §3`; `packages/domain/campaign-authority/CUSTODY.md §4.2–4.4`; `packages/domain/campaign-authority/test/native/faults.mjs`.
- Algorithm: Implement B01–B08: exact normal/recovery, fail each write including consume, actual ambiguous COMMIT branches, foreign tx and crossed tuple fields, terminal before complete/after complete, revoke before publish and expiry final check. Inspect actual selected tuple, root/scene/receipt/selector/permit counts.
- Test/source gate: Source gate only: exact file/export and decided semantics review; no runtime claim. Final offline build/P01 and assigned native scenario remain downstream.
- Negative: No partial canon or receipt, no new IDs/permit for exact historical replay.
- Stop: any material mismatch, unsafe boundary or failed assigned proof; return exact file/symbol and evidence, no speculative workaround.
- Receipt: changed paths, commit/base, source postcondition, exact focused commands/counts if run (otherwise NOT RUN), remaining P04/P05 obligations and stop reason.

## T02 | Implement history and provenance schedules | PROPOSED

- Requires: D04-E1-16, D04-E1-17; T01 source postcondition. Verified worktree and explicit commission.
- May write: `packages/domain/campaign-authority/test/native/publication.mjs`.
- Must not write: other Changes, unlisted source/config, actual host integration, private user data or real provider path.
- Read: `work/changes/open/campaign-scene-authority/PROOF.md §3`; `packages/domain/campaign-authority/FIXTURE.md §2`; `packages/domain/campaign-authority/PLAYER-SEAM.md §3`; `packages/domain/campaign-authority/test/native/faults.mjs`.
- Algorithm: Implement B09–B14: three-scene local/mounted eligible plus caretaker/reference-only; crossed source/choice/root/member/version/plan/epoch; current read interrupted, exact history/title failure, scoped pagination and unrelated grant withdrawal. Actual read-only no writes.
- Test/source gate: Source gate only: exact file/export and decided semantics review; no runtime claim. Final offline build/P01 and assigned native scenario remain downstream.
- Negative: No invented fact, no stale/foreign/latest selection, history remains exact; native execution NOT RUN.
- Stop: any material mismatch, unsafe boundary or failed assigned proof; return exact file/symbol and evidence, no speculative workaround.
- Receipt: changed paths, commit/base, source postcondition, exact focused commands/counts if run (otherwise NOT RUN), remaining P04/P05 obligations and stop reason.
