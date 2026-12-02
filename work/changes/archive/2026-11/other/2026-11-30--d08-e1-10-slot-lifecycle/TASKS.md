# D08-E1-10 | task queue (planner candidate)

Base `2fe07fa06fdfd49fb887622329429d2e6867107b`. Planner candidate; no dispatch. Serial T01 → T02 → T03 → T04. Predecessors: D08-E1-08, D08-E1-09. [Construction](../../../../../designs/archive/authenticated-api-web-integration/implementation-record/CONSTRUCTION.md); canonical environment/deployment sections. No shared generated output or runtime collision permitted.

## T01 | Exact serving-generation observation | Planner candidate; independent readiness pending

DEPTH=PATCH

Requires: verified 08 and 09 predecessor receipts. May write: `tools/dev-environments/src/application/d08-ready.mjs`, `tools/dev-environments/src/application/dev-status.mjs`.

Must not write: unassigned paths, other Changes, production or live activation. Read: `tools/dev-environments/src/application/dev-status.mjs`, `tools/dev-environments/src/rendering/dev-slot-app-graph.mjs`, `tools/dev-environments/src/application/d08-zero-barrier.mjs`, `tools/dev-environments/runtime/status.mjs`; [SLOT-CONSTRUCTION.md §S4a](../../../../../designs/archive/authenticated-api-web-integration/implementation-record/SLOT-CONSTRUCTION.md).

Algorithm: Implement exact current API/web generation, Pod/RS/Service/EndpointSlice and frozen config check; exact Pod runtime receipt and bounded web HTTP/image probes, before/after inventory fence. Extend existing web readiness only with optional exact Pod/container pair. Return roles or static refusal, no writes.

Test / source gate: Source gate; T04 owns executable proof.

Negative discriminator: Wrong launch, arbitrary selected Pod, old endpoints or stale compile receipt cannot become active.

Stop: material contract, actual source/ABI, ownership or test-route mismatch goes to planner, not executor design. No dispatch before independent readiness, explicit commission and predecessor receipt.

Receipt: exact source SHA/diff/paths, postcondition, assigned command and actual result or NOT RUN, negative outcome if assigned, unresolved mismatch. Parent owns commit/join.

## T02 | Owned launch and pending evidence | Planner candidate; independent readiness pending

DEPTH=PATCH

Requires: same Change T01 and 08/09 verified receipts. May write: `tools/dev-environments/src/application/dev-lifecycle.mjs`, `tools/dev-environments/src/cli/dev-tilt.mjs`.

Must not write: unassigned paths, other Changes, production or live activation. Read: `tools/dev-environments/src/application/dev-lifecycle.mjs`, `tools/dev-environments/src/domain/d08-fixture.mjs`, `tools/dev-environments/src/application/d08-zero-barrier.mjs`, `tools/dev-environments/src/application/d08-ready.mjs`, `tools/dev-environments/src/cli/dev-tilt.mjs`; [SLOT-CONSTRUCTION.md §S4b](../../../../../designs/archive/authenticated-api-web-integration/implementation-record/SLOT-CONSTRUCTION.md); follow that section’s exact construction ABI and its canonical owner links.

Algorithm: Under existing slot lock after process/lease admission inspect actual inventory even ordinary v2 up. D08 selected: cold zero disabled baseline, allocate existing pendingSpawn attempt, write/readback handoff and atomically verified pending metadata before spawn/enable. Scrub reserved env; only derived verified handoff passed. Preserve pending evidence across recordPendingChild, published session and forward intent; T03 owns abort and park correction. Add D08 status same-launch proof in existing CLI. Never replace unresolved with old clean parked; no new spawn until original exact writer resolved and disable barrier. Active only after same launch artifact/config/UID/generation readiness.

Test / source gate: Source gate only; later test card and joint 11 own executable proof. No native action.

Negative discriminator: Failed handoff/pending/child publication never exposes fixture or loses recovery evidence; partial rollout not ready.

Stop: any material contract, actual source/ABI, ownership or test-route mismatch goes to planner, not executor design. No dispatch before independent readiness, explicit commission and predecessor receipt.

Receipt: exact source SHA/diff/paths, postcondition, assigned command and actual result or NOT RUN, negative outcome if assigned, unresolved mismatch. Parent owns commit/join.

## T03 | Park/recovery and release fence | Planner candidate; independent readiness pending

DEPTH=PATCH

Requires: same Change T02 source receipt and exact postcondition; predecessor receipts remain valid. May write: `tools/dev-environments/src/domain/dev-environment-session.mjs`, `tools/dev-environments/src/application/dev-lifecycle.mjs`.

Must not write: unassigned paths, other Changes, production or live activation. Read: `tools/dev-environments/src/domain/dev-environment-session.mjs`, `tools/dev-environments/src/application/dev-lifecycle.mjs`, `tools/dev-environments/src/application/d08-zero-barrier.mjs`, `tools/dev-environments/src/domain/d08-fixture.mjs`; [SLOT-CONSTRUCTION.md §S4c](../../../../../designs/archive/authenticated-api-web-integration/implementation-record/SLOT-CONSTRUCTION.md); follow that section’s exact construction ABI and its canonical owner links.

Algorithm: Reconcile abortBeforePublication/clearOwnPending and all three existing park callsites per S4c. Insert positive stopped writer+zero/disable/recheck barrier before clearReservation and existing already-parked early return; apply to failure cleanup and ordinary next up. Persist/readback disabled metadata before release; remove handoff only after actual quiescence and disabled record. Pending unknown keeps evidence, lease and refuses. Orphan/missing/corrupt session with enabled inventory gates ordinary path; owner recovery only with exact positive scope, no foreign adoption. Ordinary disabled no-D08 path retains existing behavior.

Test / source gate: Source gate only; later test card and joint 11 own executable proof. No native action.

Negative discriminator: Repeated park cannot bypass actual quiescence, stale enabled template cannot activate under default up, failed write preserves evidence.

Stop: any material contract, actual source/ABI, ownership or test-route mismatch goes to planner, not executor design. No dispatch before independent readiness, explicit commission and predecessor receipt.

Receipt: exact source SHA/diff/paths, postcondition, assigned command and actual result or NOT RUN, negative outcome if assigned, unresolved mismatch. Parent owns commit/join.

## T04 | Lifecycle fault matrix | Planner candidate; independent readiness pending

DEPTH=PATCH

Requires: same Change T03 source receipt and exact postcondition; predecessor receipts remain valid. May write: `tools/dev-environments/test/d08-lifecycle.test.mjs`.

Must not write: unassigned paths, other Changes, production or live activation. Read: `tools/dev-environments/src/application/dev-lifecycle.mjs`, `tools/dev-environments/src/domain/dev-environment-session.mjs`, `tools/dev-environments/test/dev-v2-cli-startup.test.mjs`, `tools/dev-environments/test/dev-environment-session.test.mjs`; [SLOT-CONSTRUCTION.md §S4a–c](../../../../../designs/archive/authenticated-api-web-integration/implementation-record/SLOT-CONSTRUCTION.md); follow that section’s exact construction ABI and its canonical owner links.

Algorithm: Existing injectable process/lease/driver interfaces, no real cluster. Test every accepted recovery row, pre/post-spawn unknown, publication failure and restoration, forward pending, partial rollout, stale template, ordinary/park path, missing/corrupt state, zero barrier, release write and orphan cleanup. Assert exact call order and no spawn/release on ambiguity.

Test / source gate: Run exact assigned commands in PROOF.md after this card’s tests exist; no native action.

Negative discriminator: Original process identity and pending state preserved, same-launch readiness only, disabled generation before release.

Stop: any material contract, actual source/ABI, ownership or test-route mismatch goes to planner, not executor design. No dispatch before independent readiness, explicit commission and predecessor receipt.

Receipt: exact source SHA/diff/paths, postcondition, assigned command and actual result or NOT RUN, negative outcome if assigned, unresolved mismatch. Parent owns commit/join.

