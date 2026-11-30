# D08-E1-R03 | ordered task cards

Baseline `1990a421c2070db107f3428483692e1a27386fed`. Proposed, not dispatched. Serial T01 -> T02 -> T03 -> T04. [Change](CHANGE.md), [proof](PROOF.md).

## T01 | Real host scope and fixture adapters

DEPTH=PATCH

Requires: verified Change predecessor postconditions and explicit commission.

May write: tools/api-integration/scripts/d08-native-io.mjs; tools/api-integration/scripts/d08-native-io.test.mjs.

Read: d08-native-owner.mjs::observeNativeScope, readCapacity, defaultOpenExec; dev-worktree-registry.mjs::liveDevRegistryRoot, acquireSlotOperationLock; dev-environment-session.mjs::readEnvironmentSessionState; dev-status.mjs::readinessFromRemoteObservation; [CORRECTIVE-CONSTRUCTION.md](../CORRECTIVE-CONSTRUCTION.md) C6 (mapping before CLI) only.

Algorithm: Implement private factory exact real mappings, SHA/checkout/build/digest, locks, actual registry/session/P2 scope, capacity and private receipt/selection adapters; test real functions with primitive injections, no native or build subprocess in unit test.

Test / source gate: `node --test tools/api-integration/scripts/d08-native-io.test.mjs` from repository root in owned Change worktree. Source only, no live command. If the assigned module cannot compile or the predecessor contract differs, stop, do not improvise.

Negative discriminator: Wrong SHA/dirty/foreign checkout, missing artifact, corrupt receipt/selection, lock unavailable, wrong target/capacity refuse before effect.

Stop: material source/ABI/ownership mismatch, indispensable failed check, unsafe or unknown custody. No architecture decision, broader permission, unrelated rewrite or automatic native run.

Receipt: exact T-ID, owned paths/diff, result/exit and negative evidence, blocker or next; parent owns stage/commit/join.

## T02 | Owned CLI launch, park and partial watcher

DEPTH=PATCH

Requires: same Change T01 receipt.

May write: tools/api-integration/scripts/d08-native-io.mjs; tools/api-integration/scripts/d08-native-io.test.mjs.

Read: dev-tilt.mjs::direct invocation; dev-lifecycle.mjs::runDevTiltLaunch, runDevEnvironmentStop; d08-zero-barrier.mjs::inspectD08Layout, classifyD08Inventory; d08-native.mjs::withoutLock; [CORRECTIVE-CONSTRUCTION.md](../CORRECTIVE-CONSTRUCTION.md) C6 (CLI/partial) only.

Algorithm: Implement actual fixed argv, asynchronous long-lived up readiness, finite stop, same owner/lock reentry, partial state watcher and exact launcher SIGTERM cancellation (not direct Pod operation). Actual adapter tests with low-level spawn/clock/inventory fakes.

Test / source gate: `node --test tools/api-integration/scripts/d08-native-io.test.mjs` from repository root in owned Change worktree. Source only, no live command. If the assigned module cannot compile or the predecessor contract differs, stop, do not improvise.

Negative discriminator: No awaiting up exit as success, no stale PID signal, unknown or fully ready not partial, verified park before single retry, no foreign cleanup.

Stop: material source/ABI/ownership mismatch, indispensable failed check, unsafe or unknown custody. No architecture decision, broader permission, unrelated rewrite or automatic native run.

Receipt: exact T-ID, owned paths/diff, result/exit and negative evidence, blocker or next; parent owns stage/commit/join.

## T03 | Actual HTTP, browser and fault adapter binding

DEPTH=PATCH

Requires: same Change T02 receipt.

May write: tools/api-integration/scripts/d08-native-io.mjs; tools/api-integration/scripts/d08-native-io.test.mjs.

Read: d08-native-browser.mjs::WEB_ROUTES, classifyMe, proveHttpAndBrowser; d08-native-owner.mjs::execNativeFixture; d08-native.mjs::runNative fault callbacks; API-CONSTRUCTION.md A5 diagnostics; [CORRECTIVE-CONSTRUCTION.md](../CORRECTIVE-CONSTRUCTION.md) C7 (faults and ordinary checks) only.

Algorithm: Real loopback fetch/Chromium/fixed raw request contrasts, A2 tag from real me, actual blocked/busy/timeout/busy/terminate/release and shutdown drain/log/park sequence. Bounded original Pod log follower, actual borrower settlement, ordinary restart checks. Test callbacks with actual adapter logic and primitive fake observations only.

Test / source gate: `node --test tools/api-integration/scripts/d08-native-io.test.mjs` from repository root in owned Change worktree. Source only, no live command. If the assigned module cannot compile or the predecessor contract differs, stop, do not improvise.

Negative discriminator: No fabricated borrower/log/park predicate, no wrong identity or missing release, no timeout-extension or direct arbitrary SQL; native partial/refusal remains not PASS.

Stop: material source/ABI/ownership mismatch, indispensable failed check, unsafe or unknown custody. No architecture decision, broader permission, unrelated rewrite or automatic native run.

Receipt: exact T-ID, owned paths/diff, result/exit and negative evidence, blocker or next; parent owns stage/commit/join.

## T04 | Connect maintained entrypoint and truthful complete/partial evidence

DEPTH=PATCH

Requires: same Change T03 receipt.

May write: tools/api-integration/scripts/d08-native.mjs; tools/api-integration/scripts/d08-native.test.mjs; tools/api-integration/scripts/d08-native-io.mjs; tools/api-integration/scripts/d08-native-io.test.mjs.

Read: d08-native.mjs::main, runNative, isDirectInvocation; d08-native-io.mjs::createNativeIo; d08-native-owner.mjs::writeRunReceipt; tools/api-integration/package.json::test:d08-native; [CORRECTIVE-CONSTRUCTION.md](../CORRECTIVE-CONSTRUCTION.md) C7 (composed closure) only.

Algorithm: Wire default factory after private plan check, preserve import inertness. Reconcile CLI lock release/reacquire (partial watcher and shutdown included), actual closed HTTP request shape, phase/uncertainty/proofCodes, complete repeat read-only ABSENCE_VERIFIED, partial nonzero and no false full PASS. Test composed real factory with injected primitive inputs, actual graph and transport predicates; no native entry invocation.

Test / source gate: `pnpm --filter @offscreen/api-integration build && node --test tools/api-integration/scripts/d08-native-owner.test.mjs tools/api-integration/scripts/d08-native-browser.test.mjs tools/api-integration/scripts/d08-native-io.test.mjs tools/api-integration/scripts/d08-native.test.mjs` from repository root in owned Change worktree. Source only, no live command. If the assigned module cannot compile or the predecessor contract differs, stop, do not improvise.

Negative discriminator: Valid plan reaches real adapter read-only scope; missing/invalid plan no IO; known complete repeat not native PASS; partial not success; any uncertain mutation stops without cleanup/retry.

Stop: material source/ABI/ownership mismatch, indispensable failed check, unsafe or unknown custody. No architecture decision, broader permission, unrelated rewrite or automatic native run.

Receipt: exact T-ID, owned paths/diff, result/exit and negative evidence, blocker or next; parent owns stage/commit/join.
