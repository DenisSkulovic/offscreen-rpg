# D08-E1-R03 | ordered task cards

Baseline `1990a421c2070db107f3428483692e1a27386fed`. Proposed, not dispatched. Serial T01 -> T02 -> T03 -> T04. [Change](CHANGE.md), [proof](PROOF.md).

## T01 | Real host scope and fixture adapters

DEPTH=PATCH

Requires: verified Change predecessor postconditions and explicit commission.

May write: tools/api-integration/scripts/d08-native-io.mjs; tools/api-integration/scripts/d08-native-io.test.mjs.

Read: d08-native-owner.mjs::observeNativeScope, readCapacity, defaultOpenExec; dev-worktree-registry.mjs::liveDevRegistryRoot, acquireSlotOperationLock; dev-environment-session.mjs::readEnvironmentSessionState; dev-status.mjs::readinessFromRemoteObservation; [CORRECTIVE-CONSTRUCTION.md](../../../../../designs/archive/authenticated-api-web-integration/implementation-record/CORRECTIVE-CONSTRUCTION.md) C6 (mapping before CLI) only.

Algorithm: Implement private factory exact real mappings, SHA/checkout/build/digest, locks, actual registry/session/P2 scope, capacity and private receipt/selection adapters; test real functions with primitive injections, no native or build subprocess in unit test.


Bind C4 absolute deadlineAt through every physical callback and nested spawn, including selected S4a, readD08Inventory, resolveDevImageConfigIds and readCapacity; recheck after blocking return.

Test / source gate: `node --test tools/api-integration/scripts/d08-native-io.test.mjs` from repository root in owned Change worktree. Source only, no live command. If the assigned module cannot compile or the predecessor contract differs, stop, do not improvise.

Negative discriminator: Wrong SHA/dirty/foreign checkout, missing artifact, corrupt receipt/selection, lock unavailable, wrong target/capacity refuse before effect.

Additional required discriminator: Fake clock consumes budget across inventory, Docker, capacity: decreased timeout and zero later dispatch after expiry, including late success.

Stop: material source/ABI/ownership mismatch, indispensable failed check, unsafe or unknown custody. No architecture decision, broader permission, unrelated rewrite or automatic native run.

Receipt: exact T-ID, owned paths/diff, result/exit and negative evidence, blocker or next; parent owns stage/commit/join.

## T02 | Owned CLI launch, park and partial watcher

DEPTH=PATCH

Requires: same Change T01 receipt.

May write: tools/api-integration/scripts/d08-native-io.mjs; tools/api-integration/scripts/d08-native-io.test.mjs.

Read: dev-tilt.mjs::direct invocation; dev-lifecycle.mjs::runDevTiltLaunch, runDevEnvironmentStop; d08-zero-barrier.mjs::inspectD08Layout, classifyD08Inventory; d08-native.mjs::withoutLock; [CORRECTIVE-CONSTRUCTION.md](../../../../../designs/archive/authenticated-api-web-integration/implementation-record/CORRECTIVE-CONSTRUCTION.md) C6 (CLI/partial) only.

Algorithm: Implement actual fixed argv, asynchronous long-lived up readiness, finite stop, same owner/lock reentry, partial state watcher and exact launcher SIGTERM cancellation (not direct Pod operation). Actual adapter tests with low-level spawn/clock/inventory fakes.


Implement C7 startStopOwner ticket and separately bounded completion: actual CLI stop initiated after lock release, no wait/reacquire inside short fault callback; complete only after host transport finish, then same-owner park under new lock.

Test / source gate: `node --test tools/api-integration/scripts/d08-native-io.test.mjs` from repository root in owned Change worktree. Source only, no live command. If the assigned module cannot compile or the predecessor contract differs, stop, do not improvise.

Negative discriminator: No awaiting up exit as success, no stale PID signal, unknown or fully ready not partial, verified park before single retry, no foreign cleanup.

Additional required discriminator: Stop may take >10s after finished helper; no extending fault bound, no early reacquire or settlement on missing park.

Stop: material source/ABI/ownership mismatch, indispensable failed check, unsafe or unknown custody. No architecture decision, broader permission, unrelated rewrite or automatic native run.

Receipt: exact T-ID, owned paths/diff, result/exit and negative evidence, blocker or next; parent owns stage/commit/join.

## T03 | Actual HTTP, browser and fault adapter binding

DEPTH=PATCH

Requires: same Change T02 receipt.

May write: tools/api-integration/scripts/d08-native-io.mjs; tools/api-integration/scripts/d08-native-io.test.mjs.

Read: d08-native-browser.mjs::WEB_ROUTES, classifyMe, proveHttpAndBrowser; d08-native-owner.mjs::execNativeFixture; d08-native.mjs::runNative fault callbacks; API-CONSTRUCTION.md A5 diagnostics; [CORRECTIVE-CONSTRUCTION.md](../../../../../designs/archive/authenticated-api-web-integration/implementation-record/CORRECTIVE-CONSTRUCTION.md) C7 (faults and ordinary checks) only.

Algorithm: Real loopback fetch/Chromium/fixed raw request contrasts, A2 tag from real me, actual blocked/busy/timeout/busy/terminate/release and shutdown drain/log/park sequence. Bounded original Pod log follower, actual borrower settlement, ordinary restart checks. Test callbacks with actual adapter logic and primitive fake observations only.


Implement C7 stage 1 callback (terminate/release and return ticket, never await park/finish) and stage 2 actual original HTTP/log predicates with stop deadline. Consume C4 exact direct/raw response shape.

Test / source gate: `node --test tools/api-integration/scripts/d08-native-io.test.mjs` from repository root in owned Change worktree. Source only, no live command. If the assigned module cannot compile or the predecessor contract differs, stop, do not improvise.

Negative discriminator: No fabricated borrower/log/park predicate, no wrong identity or missing release, no timeout-extension or direct arbitrary SQL; native partial/refusal remains not PASS.

Additional required discriminator: No synthetic drain or settlement; failure/timeout/missing release leaves fault-uncertain; no long CLI wait inside fault callback.

Stop: material source/ABI/ownership mismatch, indispensable failed check, unsafe or unknown custody. No architecture decision, broader permission, unrelated rewrite or automatic native run.

Receipt: exact T-ID, owned paths/diff, result/exit and negative evidence, blocker or next; parent owns stage/commit/join.

## T04 | Connect maintained entrypoint and truthful complete/partial evidence

DEPTH=PATCH

Requires: same Change T03 receipt.

May write: tools/api-integration/scripts/d08-native.mjs; tools/api-integration/scripts/d08-native.test.mjs; tools/api-integration/scripts/d08-native-io.mjs; tools/api-integration/scripts/d08-native-io.test.mjs.

Read: d08-native.mjs::main, runNative, isDirectInvocation; d08-native-io.mjs::createNativeIo; d08-native-owner.mjs::writeRunReceipt; tools/api-integration/package.json::test:d08-native; [CORRECTIVE-CONSTRUCTION.md](../../../../../designs/archive/authenticated-api-web-integration/implementation-record/CORRECTIVE-CONSTRUCTION.md) C7 (composed closure) only.

Algorithm: Wire default factory after private plan check, preserve import inertness. Reconcile CLI lock release/reacquire (partial watcher and shutdown included), actual closed HTTP request shape, phase/uncertainty/proofCodes, complete repeat read-only ABSENCE_VERIFIED, partial nonzero and no false full PASS. Test composed real factory with injected primitive inputs, actual graph and transport predicates; no native entry invocation.


Wire runner dbOp deadlineAt before first observe, startStopOwner/completeShutdown ticket into actual host operation, explicit replacement-lock writeReceipt CAS and disabled receipt result; run C7 composed test through real runNative+execNativeFixture+receipt writer+physical adapters (primitive fakes only).

Test / source gate: `pnpm --filter @offscreen/api-integration build && node --test tools/api-integration/scripts/d08-native-owner.test.mjs tools/api-integration/scripts/d08-native-browser.test.mjs tools/api-integration/scripts/d08-native-io.test.mjs tools/api-integration/scripts/d08-native.test.mjs` from repository root in owned Change worktree. Source only, no live command. If the assigned module cannot compile or the predecessor contract differs, stop, do not improvise.

Negative discriminator: Valid plan reaches real adapter read-only scope; missing/invalid plan no IO; known complete repeat not native PASS; partial not success; any uncertain mutation stops without cleanup/retry.

Additional required discriminator: Old A held at intent; stop releases A; helper finish before long park; actual B held at CAS. Cross failed finish, reacquisition, changed receipt/owner, missing logs/park, deadline: retain uncertainty, no later effect.

Stop: material source/ABI/ownership mismatch, indispensable failed check, unsafe or unknown custody. No architecture decision, broader permission, unrelated rewrite or automatic native run.

Receipt: exact T-ID, owned paths/diff, result/exit and negative evidence, blocker or next; parent owns stage/commit/join.
