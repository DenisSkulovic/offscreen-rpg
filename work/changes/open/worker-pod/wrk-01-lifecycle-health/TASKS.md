# WRK-01 | task queue

Base: CHANGE. Proposed; none selected. T01 → T02 → T03 serial, shared tests/build. Source map and proof: SOURCE-MAP. All paths relative repo root. No extra abstraction.

## T01 | Adopt native one-shot handle | PLANNER-READY (candidate only)

DEPTH=PATCH

Requires TMP E1 exports. May write `apps/worker/src/roles/temporal-probe/index.ts`, `apps/worker/test/temporal-probe.test.mjs`. Read role entry, `bootstrap.ts` RunningRole, foundation `src/worker.ts`, existing probe test. Keep explicit Runtime.install({shutdownSignals:[]}) once before native acquisition and check signal before install. Call `startTemporalWorker` with exact existing routing, workflow path, `{ping,holdProbe}`, 4/4 slots, floor half and .8 shutdown budget, signal. Return `termination`, `isReady: () => handle.getStatus().runState === 'RUNNING'`, `close: () => handle.close()`. Remove duplicate safeClose/aggregate and legacy host imports. For focused app tests keep narrow start function seam (already existing dependency injection for composition), replace openHost fake by one-shot start fake; assert no second Client, options and abort propagation. No new production DI types beyond existing role test seam. Test source gate then T03 package checks. Stop if exact installed signature differs. Receipt: removed legacy app import, preserved native options.

## T02 | Lifecycle semantics | PLANNER-READY (candidate only)

DEPTH=PATCH

May write `apps/worker/src/bootstrap.ts`, `apps/worker/test/lifecycle.test.mjs`. Read `createWorkerBootstrap` and lifecycle tests, native handle contract. Keep single process signal owner, shared shutdown deadline, no second state machine. Latch startup-complete once serving initialization finishes; startup remains true on subsequent drain, ready false immediately on intent/failure, local live until process done. In startup rejection handler only suppress the exact owned abort reason if controller aborted due to ordinary shutdown intent and no previous failure (not AggregateError or arbitrary AbortError); otherwise existing fail path. Ensure existing acquisition settlement is awaited, then close role and health; sticky first failure, deadline cannot flip to success. Do not close dependencies before borrowers; no telemetry until WRK-02. Tests: signal before/during connection/late acquisition, abort-specific zero exit, distinct cleanup failure nonzero, no ready after intent, repeated signals, deadline and late settlement, startup latch. Source gate; T03 builds/tests. Stop if genuine independent failure would be hidden. Receipt: failure and ordering cases.

## T03 | Standard health paths and render convergence | PLANNER-BLOCKED pending exact path census

DEPTH=PATCH

Requires T02 and planner-verified exact health path census (before readiness; not delegated to implementer). May write `apps/worker/src/health/server.ts`, `apps/worker/test/lifecycle.test.mjs`, `apps/worker/test/integration/native-process.test.mjs`, `infra/workloads/chart/templates/worker.yaml`, `infra/workloads/tests/worker-deployment.test.mjs`, and worker-specific assertions in `tools/dev-environments/src/rendering/dev-slot-app-graph.mjs` if mapped. Read `healthCode`, shared worker probe template, native process polling, render test expectations. Rename only Worker GET paths `/startup`→`/startupz`, `/ready`→`/readyz`, `/live`→`/livez`; preserve empty status, no-store, exact paths, unknown/method 404. Same helper serves dev/release; do not alter API/Web/legacy deployment paths. Assert old paths rejected, drain readiness 503, health port unchanged; no fake `/metrics` here. Run SOURCE-MAP focused checks. Stop on newly discovered path consumers or ambiguous dev owner; no global replace. Receipt: exact chart and source path agreement; native suite not run unless separately authorized.
