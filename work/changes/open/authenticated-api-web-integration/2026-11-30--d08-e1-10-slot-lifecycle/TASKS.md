# D08-E1-10 | task queue (draft)

Base `c8820f03cc2f787932faf0f8cec1ee6c07b41427`. Proposed; no dispatch. Serial T01 → T02 → T03. Predecessors: D08-E1-08, D08-E1-09. [Construction](../CONSTRUCTION.md); canonical environment/deployment sections. No shared generated output or runtime collision permitted.

## T01 | Owned launch and pending evidence | Proposed (planner audit pending)

DEPTH=PATCH

Requires: Change predecessors and prior card source postcondition if any. May write: `tools/dev-environments/src/application/dev-lifecycle.mjs`.

Must not write: unassigned paths, other Changes, production or live activation. Read: `tools/dev-environments/src/application/dev-lifecycle.mjs`, `tools/dev-environments/src/domain/d08-fixture.mjs`, `tools/dev-environments/src/application/d08-zero-barrier.mjs`, `tools/dev-environments/src/rendering/dev-slot-app-graph.mjs`; [construction mapping](../CONSTRUCTION.md) and its direct canonical section for this boundary.

Algorithm: Under existing slot lock after process/lease admission inspect actual inventory even ordinary v2 up. D08 selected: cold zero disabled baseline, allocate existing pendingSpawn attempt, write/readback handoff and atomically verified pending metadata before spawn/enable. Scrub reserved env; only derived verified handoff passed. Preserve pending evidence across recordPendingChild, abortBeforePublication, clearOwnPending/restore, published session and forward intent. Never replace unresolved with old clean parked; no new spawn until original exact writer resolved and disable barrier. Active only after same launch artifact/config/UID/generation readiness.

Test / source gate: Source gate only; later test card and joint 11 own executable proof. No native action.

Negative discriminator: Failed handoff/pending/child publication never exposes fixture or loses recovery evidence; partial rollout not ready.

Stop: any material contract, actual source/ABI, ownership or test-route mismatch goes to planner, not executor design. No dispatch until exact mapping is complete and independent readiness/commission.

Receipt: exact source SHA/diff/paths, postcondition, assigned command and actual result or NOT RUN, negative outcome if assigned, unresolved mismatch. Parent owns commit/join.

## T02 | Park/recovery and release fence | Proposed (planner audit pending)

DEPTH=PATCH

Requires: Change predecessors and prior card source postcondition if any. May write: `tools/dev-environments/src/domain/dev-environment-session.mjs`, `tools/dev-environments/src/application/dev-lifecycle.mjs`.

Must not write: unassigned paths, other Changes, production or live activation. Read: `tools/dev-environments/src/domain/dev-environment-session.mjs`, `tools/dev-environments/src/application/dev-lifecycle.mjs`, `tools/dev-environments/src/application/d08-zero-barrier.mjs`, `tools/dev-environments/src/domain/d08-fixture.mjs`; [construction mapping](../CONSTRUCTION.md) and its direct canonical section for this boundary.

Algorithm: Insert positive stopped writer+zero/disable/recheck barrier before clearReservation and existing already-parked early return; apply to failure cleanup and ordinary next up. Persist/readback disabled metadata before release; remove handoff only after actual quiescence and disabled record. Pending unknown keeps evidence, lease and refuses. Orphan/missing/corrupt session with enabled inventory gates ordinary path; owner recovery only with exact positive scope, no foreign adoption. Ordinary disabled no-D08 path retains existing behavior.

Test / source gate: Source gate only; later test card and joint 11 own executable proof. No native action.

Negative discriminator: Repeated park cannot bypass actual quiescence, stale enabled template cannot activate under default up, failed write preserves evidence.

Stop: any material contract, actual source/ABI, ownership or test-route mismatch goes to planner, not executor design. No dispatch until exact mapping is complete and independent readiness/commission.

Receipt: exact source SHA/diff/paths, postcondition, assigned command and actual result or NOT RUN, negative outcome if assigned, unresolved mismatch. Parent owns commit/join.

## T03 | Lifecycle fault matrix | Proposed (planner audit pending)

DEPTH=PATCH

Requires: Change predecessors and prior card source postcondition if any. May write: `tools/dev-environments/test/d08-lifecycle.test.mjs`.

Must not write: unassigned paths, other Changes, production or live activation. Read: `tools/dev-environments/src/application/dev-lifecycle.mjs`, `tools/dev-environments/src/domain/dev-environment-session.mjs`, `tools/dev-environments/test/dev-v2-cli-startup.test.mjs`, `tools/dev-environments/test/dev-environment-session.test.mjs`; [construction mapping](../CONSTRUCTION.md) and its direct canonical section for this boundary.

Algorithm: Existing injectable process/lease/driver interfaces, no real cluster. Test every accepted recovery row, pre/post-spawn unknown, publication failure and restoration, forward pending, partial rollout, stale template, ordinary/park path, missing/corrupt state, zero barrier, release write and orphan cleanup. Assert exact call order and no spawn/release on ambiguity.

Test / source gate: Assigned focused proof in PROOF.md; confirm exact command/fixture in final planner audit.

Negative discriminator: Original process identity and pending state preserved, same-launch readiness only, disabled generation before release.

Stop: any material contract, actual source/ABI, ownership or test-route mismatch goes to planner, not executor design. No dispatch until exact mapping is complete and independent readiness/commission.

Receipt: exact source SHA/diff/paths, postcondition, assigned command and actual result or NOT RUN, negative outcome if assigned, unresolved mismatch. Parent owns commit/join.

