# D08-E1-R01 | ordered task cards

Baseline `1990a421c2070db107f3428483692e1a27386fed`. Proposed, not dispatched. Serial T01 -> T02 -> T03 -> T04. [Change](CHANGE.md), [proof](PROOF.md).

## T01 | Inventory layout and zero-CAS identity

DEPTH=PATCH

Requires: verified Change predecessor postconditions and explicit commission.

May write: tools/dev-environments/src/application/d08-zero-barrier.mjs; tools/dev-environments/test/d08-zero-barrier.test.mjs.

Read: d08-zero-barrier.mjs::classifyD08Inventory, planDisable; d08-fixture-render.mjs::locate; d08-zero-barrier.test.mjs raw inventory fixtures; [CORRECTIVE-CONSTRUCTION.md](../../../../../designs/archive/authenticated-api-web-integration/implementation-record/CORRECTIVE-CONSTRUCTION.md) C1 only.

Algorithm: Add read-only layout discriminator separate from strict S2; exact canonical containers/namespace and descendant ownership, marker scan, known historical zero RS. Test actual raw desired-one versus zero graph and foreign/missing/marker/UID contrasts.

Test / source gate: `node --test tools/dev-environments/test/d08-zero-barrier.test.mjs` from repository root in owned Change worktree. Source only, no live command. If the assigned module cannot compile or the predecessor contract differs, stop, do not improvise.

Negative discriminator: Serving cannot satisfy S2; foreign/missing/unknown not absent, selected marker in unrelated role refuses, wrong canonical name never patched.

Stop: material source/ABI/ownership mismatch, indispensable failed check, unsafe or unknown custody. No architecture decision, broader permission, unrelated rewrite or automatic native run.

Receipt: exact T-ID, owned paths/diff, result/exit and negative evidence, blocker or next; parent owns stage/commit/join.

## T02 | Mandatory ordinary up, park and rollback custody

DEPTH=PATCH

Requires: same Change T01 receipt.

May write: tools/dev-environments/src/application/dev-lifecycle.mjs; tools/dev-environments/src/domain/dev-environment-session.mjs; tools/dev-environments/test/d08-lifecycle.test.mjs; tools/dev-environments/test/dev-tilt.test.mjs; tools/dev-environments/test/dev-v2-cli-startup.test.mjs; tools/dev-environments/test/dev-agent-worker.test.mjs; tools/dev-environments/test/dev-fu03-startup.test.mjs.

Read: dev-lifecycle.mjs::runDevTiltLaunch, makeD08ParkBarrier, rollbackFailedOwnedStartup, d08OwnerObserver; dev-environment-session.mjs::parkSelectedEnvironment; [CORRECTIVE-CONSTRUCTION.md](../../../../../designs/archive/authenticated-api-web-integration/implementation-record/CORRECTIVE-CONSTRUCTION.md) C2 (lifecycle) only.

Additional exact anchor: dev-environment-session.mjs::readEnvironmentSessionState, writeEnvironmentSessionVerified, parkSelectedEnvironment local failure writer

Algorithm: Implement all production v2 paths, preflight before signal/scale, actual stopped/port/owner/UID fences, zero barrier before release, no-session positive absence vs corrupt, preserve receipts. Replace old test assumptions with actual raw inventory injection; no prod test bypass.


Implement C2 exact-prior transition, including all raw/failure/final writers in actual parkSelectedEnvironment and launch/rollback caller. Capture rawText and use expectedPrior+slotLock verified CAS; distinguish authority ambiguity (zero further writes/effects) from operational failure under retained authority.

Test / source gate: `node --test tools/dev-environments/test/d08-lifecycle.test.mjs tools/dev-environments/test/dev-tilt.test.mjs tools/dev-environments/test/dev-v2-cli-startup.test.mjs tools/dev-environments/test/dev-agent-worker.test.mjs tools/dev-environments/test/dev-fu03-startup.test.mjs` from repository root in owned Change worktree. Source only, no live command. If the assigned module cannot compile or the predecessor contract differs, stop, do not improvise.

Negative discriminator: Ordinary no metadata with enabled/unknown inventory: no spawn/signal/scale/release; corrupt/missing-session distinction; stale owner/session/UID and already-parked residue retain custody.

Additional required discriminator: Same-launch B changes between capture A and guard or final CAS: B bytes untouched, no further signal/scale/release/unlink; positive owned failure persists incomplete only under current lock.

Stop: material source/ABI/ownership mismatch, indispensable failed check, unsafe or unknown custody. No architecture decision, broader permission, unrelated rewrite or automatic native run.

Receipt: exact T-ID, owned paths/diff, result/exit and negative evidence, blocker or next; parent owns stage/commit/join.

## T03 | Read-only status and optional exec orphan refusal

DEPTH=PATCH

Requires: same Change T02 receipt.

May write: tools/dev-environments/src/cli/dev-tilt.mjs; tools/dev-environments/src/application/dev-agent-client.mjs; tools/dev-environments/src/application/dev-api-foundation-client.mjs; tools/dev-environments/test/dev-tilt.test.mjs; tools/dev-environments/test/dev-agent-proof-session.test.mjs; tools/dev-environments/test/dev-api-foundation-client.test.mjs; tools/dev-environments/test/dev-agent-status-wiring.test.mjs; tools/dev-environments/test/dev-agent-worker.test.mjs; tools/dev-environments/test/dev-api-foundation-joint.test.mjs.

Read: dev-tilt.mjs::runDevSelectedStatusCli; dev-agent-client.mjs::verifyIdentity, withOwnedAgentExec; dev-api-foundation-client.mjs::verifyApiIdentity, withOwnedApiExec; [CORRECTIVE-CONSTRUCTION.md](../../../../../designs/archive/authenticated-api-web-integration/implementation-record/CORRECTIVE-CONSTRUCTION.md) C2 (status/exec) only.

Algorithm: Add fresh C1 inventory gate under existing ownership, status active/parked distinction and selected S4a; optional operator exec only ordinary disabled, existing same identity verification before/after. Inject complete inventory in affected existing tests, preserve operator contracts.

Test / source gate: `node --test tools/dev-environments/test/dev-tilt.test.mjs tools/dev-environments/test/dev-agent-proof-session.test.mjs tools/dev-environments/test/dev-api-foundation-client.test.mjs tools/dev-environments/test/dev-agent-status-wiring.test.mjs tools/dev-environments/test/dev-agent-worker.test.mjs tools/dev-environments/test/dev-api-foundation-joint.test.mjs` from repository root in owned Change worktree. Source only, no live command. If the assigned module cannot compile or the predecessor contract differs, stop, do not improvise.

Negative discriminator: Orphan enabled/partial or unknown inventory with absent D08 metadata cannot report ready or spawn exec; known ordinary valid optional role still allowed.

Stop: material source/ABI/ownership mismatch, indispensable failed check, unsafe or unknown custody. No architecture decision, broader permission, unrelated rewrite or automatic native run.

Receipt: exact T-ID, owned paths/diff, result/exit and negative evidence, blocker or next; parent owns stage/commit/join.

## T04 | Actual S4a selected readiness composition

DEPTH=PATCH

Requires: same Change T03 receipt.

May write: tools/dev-environments/src/application/d08-ready.mjs; tools/dev-environments/src/application/dev-status.mjs; tools/dev-environments/test/d08-lifecycle.test.mjs; tools/dev-environments/test/d08-joint.test.mjs.

Read: d08-ready.mjs::judge, observeD08PodReadiness, observeD08Ready; dev-status.mjs::collectWebDevServerReadiness, resolveDevImageConfigIds; [CORRECTIVE-CONSTRUCTION.md](../../../../../designs/archive/authenticated-api-web-integration/implementation-record/CORRECTIVE-CONSTRUCTION.md) C3 only.

Algorithm: Strengthen selected graph and physical probes as C3; actual default readiness implementation in tests using fake command outputs only. Keep role result shape and v1/default behavior.

Test / source gate: `node --test tools/dev-environments/test/d08-lifecycle.test.mjs tools/dev-environments/test/d08-joint.test.mjs` from repository root in owned Change worktree. Source only, no live command. If the assigned module cannot compile or the predecessor contract differs, stop, do not improvise.

Negative discriminator: Actual rendered enabled graph with current receipt and exact marked 428 probes passes; wrong digest/UID, stale generation, unmarked/wrong route response refuse. No fake top-level readiness success.

Stop: material source/ABI/ownership mismatch, indispensable failed check, unsafe or unknown custody. No architecture decision, broader permission, unrelated rewrite or automatic native run.

Receipt: exact T-ID, owned paths/diff, result/exit and negative evidence, blocker or next; parent owns stage/commit/join.
