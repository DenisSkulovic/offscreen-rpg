# D04-E1-19 | ordered task cards

Proposed; predecessor D04-E1-16, D04-E1-17. All tasks serial within this Change. DEPTH=PATCH, exact target and ownership per CHANGE.md. Parent launches one bounded worker at a time; no discovery/re-architecture. Use selected implementation contracts and actual source anchors; new D04 paths are planned predecessors, not source at planning baseline. Each card ends with compact receipt.

## T01 | Implement same-transaction and recovery publication schedules | PROPOSED

- Requires: D04-E1-16, D04-E1-17. Verified worktree and explicit commission.
- May write: `packages/domain/campaign-authority/test/native/publication.mjs`.
- Must not write: other Changes, unlisted source/config, actual host integration, private user data or real provider path.
- Read: `work/changes/open/campaign-scene-authority/CONSTRUCTION.md §§4.1,6.2–6.3`; `work/changes/open/campaign-scene-authority/PROOF.md §3`; `packages/domain/campaign-authority/CUSTODY.md §4.2–4.4`; `packages/domain/campaign-authority/test/native/faults.mjs`; `packages/domain/campaign-authority/FIXTURE.md §2`.
- Algorithm: B01–B08 selected normal and recovery publication; B02 each actual adopt-*/publish-*/permit-consume rollback, B03 phase-specific actual COMMIT branches, B04/B05 crossed/fenced, B06-prep and B08-prep exact live recovery preparation with crossed/revoked/expired, unknown prep both branches and no consume/reallocation, actual final-clock after prep/final writes, B07 actual grant race, no fake rollback. Assert exact primary result/root/member/scene/receipt/selector/permit counts. Use closed §6.2 arm/release/finish and exact selected scenario IDs; require all actual physical occurrences, source-derived signatures and no silent skip.
- Test/source gate: Source gate only: exact file/export and decided semantics review; no runtime claim. Final offline build/P01 and assigned native scenario remain downstream.
- Negative: No partial canon or receipt, no new IDs/permit for exact historical replay. Missing/wrong/duplicate fault hit, wrong scope/forward count or unproved final-clock/primary outcome fails affected native case; no production hook.
- Stop: any material mismatch, unsafe boundary or failed assigned proof; return exact file/symbol and evidence, no speculative workaround.
- Receipt: changed paths, commit/base, source postcondition, exact focused commands/counts if run (otherwise NOT RUN), remaining P04/P05 obligations and stop reason.

## T02 | Implement history and provenance schedules | PROPOSED

- Requires: D04-E1-16, D04-E1-17; T01 source postcondition. Verified worktree and explicit commission.
- May write: `packages/domain/campaign-authority/test/native/publication.mjs`.
- Must not write: other Changes, unlisted source/config, actual host integration, private user data or real provider path.
- Read: `work/changes/open/campaign-scene-authority/CONSTRUCTION.md §§6.2–6.3`; `work/changes/open/campaign-scene-authority/PROOF.md §3`; `packages/domain/campaign-authority/FIXTURE.md §2`; `packages/domain/campaign-authority/PLAYER-SEAM.md §3`; `packages/domain/campaign-authority/test/native/faults.mjs`.
- Algorithm: B09–B14 exact three-scene local/mounted positive and caretaker/reference-only negative, crossed source and retained history, B13 initial-selector-commit real read-only ACK barrier before head advance, exact current final recheck, no read mutation. Use §6.2–6.3 control/point API; actual scope and trace counters. Use closed §6.2 arm/release/finish and exact selected scenario IDs; require all actual physical occurrences, source-derived signatures and no silent skip.
- Test/source gate: Source gate only: exact file/export and decided semantics review; no runtime claim. Final offline build/P01 and assigned native scenario remain downstream.
- Negative: No invented fact, no stale/foreign/latest selection, history remains exact; native execution NOT RUN. Missing/wrong/duplicate fault hit, wrong scope/forward count or unproved final-clock/primary outcome fails affected native case; no production hook.
- Stop: any material mismatch, unsafe boundary or failed assigned proof; return exact file/symbol and evidence, no speculative workaround.
- Receipt: changed paths, commit/base, source postcondition, exact focused commands/counts if run (otherwise NOT RUN), remaining P04/P05 obligations and stop reason.
