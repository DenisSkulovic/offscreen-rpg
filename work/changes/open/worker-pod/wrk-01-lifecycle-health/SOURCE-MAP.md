# WRK-01 | Source map and proof

| Path / inspected blob | Anchor / role |
| --- | --- |
| `apps/worker/src/main.ts` (`e374d90a9123c84e865414882ac5ecf90a4e33cd`) | replace executable forwarding factory with fail-closed CLI until real compiled registration |
| `apps/worker/src/bootstrap.ts` (`11a3399440dba2f8f7025084315c25da0534197f`) | replace createWorkerBootstrap and injected runtime with actual native sequence |
| `apps/worker/src/config/env.schema.ts` (`855839c52d7075064832a2faa32ac6ca24e86d1c`) | replace fake role union and timeout envs with actual host input validation |
| `apps/worker/src/health/server.ts` (`4c3b9d20cab03625e00af8f3c7783bcd1ab580d1`) | native health bind and close, exact `*z` routes; no delayed DNS/cancel factory |
| `apps/worker/src/diagnostics.ts` (`60207e22737be2692e438361dadc8db34fffcdcb`) | remove local catalog/serializer; temporary fixed safe messages |
| `apps/worker/src/roles/temporal-probe/{index,activities,workflows}.ts` | delete production role; activities blob `7a0753de52625708254fccb4c60b9325aa0dc668`, workflow `b55259a065f27ea96f8a5c8424ba0783ee58c2bc`, move actual workloads only to test fixtures |
| `apps/worker/test/integration/native-process.test.mjs` (`ef82524f8be940055b7f7407fb512e3026eb5aab`) | WORKER_MAIN line16, spawn ~303, readiness ~134 and drain ~683; fixture entry, standard probe, real native history and exit proof |
| `apps/worker/test/temporal-probe.test.mjs` (`d52b5c2aaeef9c16f8b98c2316de0ee6cc2f7c99`), `test/{config,lifecycle}.test.mjs` | retire custom host/factory assertions, keep actual admission/custody/failure/probe discriminators |
| `apps/worker/package.json` (`54768daa60bbd913049d2fc112a3b3c6c44de6f5`), tsconfig | remove legacy host runtime dependency, keep native worker 1.24.0; dev-only fixture deps, src-only compile |

INFRA owns `infra/images/release/Dockerfile.services:59–64`, worker.yaml and `_helpers.tpl` worker definitions, render/schema/profiles and chart tests. DEV owns `dev-slot-app-graph.mjs:assertRenderedGraph`, `dev-slot-topology.mjs`, `dev-status.mjs` required workload/receipt paths and actual Tilt/supervisor callers. Do not edit them from this Change. Verify owner-compatible `worker.enabled:false` render omits Worker entirely, no desired-zero classifier, no old role env/health expectations or fixture artifact assertions before integration. Actual local tracked caller census on `temporal-probe|offscreen-worker-probe|workerHoldProbe|workerProbe|holdProbe|startTemporalProbeRole|WORKER_STARTUP_TIMEOUT_MS|WORKER_SHUTDOWN_TIMEOUT_MS|@offscreen/temporal-runtime` in affected app/build/render/test paths; distinguish history; external owner maps and corrects own sources. A genuine unmapped executable conflict returns to planner. No global replace.

Proof: `pnpm --filter @offscreen/worker typecheck`, `pnpm --filter @offscreen/worker build`, `pnpm --filter @offscreen/worker test`, `git diff --check`. Native `pnpm --filter @offscreen/worker test:native` only under authorized disposable fixture; includes original history and new actual native signal/acquisition witnesses as FIRST-WORKER §6. No production rollout or telemetry claim. Owner reviews actual clean release artifact/disabled render and native results; existing receipts not proof for this candidate.
