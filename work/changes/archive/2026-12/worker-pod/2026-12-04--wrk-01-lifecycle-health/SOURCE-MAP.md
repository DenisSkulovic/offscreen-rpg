# WRK-01 | Retirement source map (proposed)

Reviewed `40dd4c6d49c17ef2221b31e429077a9dc23fca0f`. Exact tracked tree and selected outcome in [FIRST-WORKER](../../../../../designs/archive/worker-pod/FIRST-WORKER.md). No dispatch authority.

| Path within `apps/worker` | Disposition |
| --- | --- |
| `src/main.ts` | Replace executable bootstrap composition with fixed refusal, exitCode 1 |
| `src/bootstrap.ts` | Delete `createWorkerBootstrap`, injected dependencies, signal/timer/state/close machinery |
| `src/config/env.schema.ts` | Delete `readWorkerConfig`, inactive/probe role/env admission and deadlines |
| `src/diagnostics.ts` | Delete `createDiagnostics`, Refusal and local catalog |
| `src/health/server.ts` | Delete `createHealthServer`, health routing and listener lifecycle |
| `src/roles/temporal-probe/{index,activities,workflows}.ts` | Delete production probe, `startTemporalProbeRole`, host import, ping/hold workflows |
| `test/{config,lifecycle,temporal-probe}.test.mjs` | Delete legacy config/factory/role tests |
| `test/integration/{native-history-assertion.test,native-history-helpers,native-process.test}.mjs` | Delete historical suite, no full port; historical receipts remain |
| `test/start.test.mjs` | New bounded actual CLI refusal test |
| `test/integration/native-drain.test.mjs`, `test/fixtures/workflows.ts` | New small provider-free SDK execution/drain fixture with linked physical attempt proof |
| `package.json`, `README.md` | Remove runtime deps/scripts for old suite, native SDK deps test-only, update active docs |
| `tsconfig.json` | Unchanged src-only build |

Shared lockfile normal pnpm regeneration only under owner custody. INFRA owns existing worker.yaml/`_helpers.tpl`/profiles, `Dockerfile.services` worker stage/probe assertion, image graph, release/CI/test closure; DEV owns `dev-slot-app-graph.mjs:assertRenderedGraph`, `dev-slot-topology.mjs:ACTIVE_SLOT_WORKLOADS`, `dev-status.mjs` freshness/readiness and corresponding tools. TMP owns old package/qualification and actual external consumers, not this app. Existing TMP census includes `infra/images/common/workspace-graph.test.mjs`, `infra/images/development/sync-plan.test.mjs`, Agents and inference verification and joint Temporal runner. They require owner disposition; no shared edits by WRK.

Before readiness, local revision-bound tracked-reference census for `temporal-probe|offscreen-worker-probe|workerHoldProbe|workerProbe|holdProbe|startTemporalProbeRole|WORKER_STARTUP_TIMEOUT_MS|WORKER_SHUTDOWN_TIMEOUT_MS|@offscreen/temporal-runtime|@offscreen/worker|game-worker|test:native` including scripts/manifests/CI/render/test discovery. Classify real executable, retained recovery identity, historical docs and unrelated symbols; no global replace. Offline: clean owned build, `pnpm --filter @offscreen/worker typecheck`, `build`, `test`, actual compiled/dependency closure, `git diff --check`; shared owners prove disabled render and no Worker image/build/ready role. Native `test:native` only under authorized disposable local fixture; no product/cluster/telemetry proof. Stop for unexpected real consumer or incompatible shared contract, do not silently delete or fake success. No checks run in design assignment.
