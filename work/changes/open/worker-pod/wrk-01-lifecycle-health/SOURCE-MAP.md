# WRK-01 | Source map and proof

| Path / inspected blob | Anchor / role |
| --- | --- |
| `apps/worker/src/roles/temporal-probe/index.ts` (`c7cd9dcad7ed3039895bb42ff81a7bd360169546`) | `startTemporalProbeRole`, native routing/slots/grace; replace wrapper with TMP handle; Runtime install moves to bootstrap |
| `apps/worker/src/bootstrap.ts` (`11a3399440dba2f8f7025084315c25da0534197f`) | `createWorkerBootstrap`, `beginShutdown`, `doShutdown`, `startup`, `finish`: replace factory/state/deferred completion with one linear async lifetime |
| `apps/worker/src/main.ts` (`e374d90a9123c84e865414882ac5ecf90a4e33cd`) | `main`, executable guard and forwarding adapters; remove redundant dependency forwarding, keep CLI exit |
| `apps/worker/src/config/env.schema.ts` (`855839c52d7075064832a2faa32ac6ca24e86d1c`) | `timeoutMs`, `lifecycleSchema`, `readWorkerConfig`; cap budgets, literal IP validation, keep temporary role/queue behavior until WRK-03 |
| `apps/worker/src/health/server.ts` (`4c3b9d20cab03625e00af8f3c7783bcd1ab580d1`) | `healthCode`, `createHealthServer`: native Server, await bind settlement, no DNS/injected factory; exact new paths in T03 |
| `apps/worker/test/{config,lifecycle,temporal-probe}.test.mjs` | replace obsolete adapter and fake phase assertions with real semantics; direct test control only |
| `apps/worker/test/integration/native-process.test.mjs` (`ef82524f8be940055b7f7407fb512e3026eb5aab`) | health polling ~134,683, drain diagnostic, five native recovery scenarios; child entry moves only in WRK-03 |
| `infra/workloads/chart/templates/worker.yaml` (`4cb1255c3c5b8e61cea404eb3f383b810d6483b7`) | `offscreen-app.worker.healthProbes` shared by dev `_helpers.tpl` ~884 and release; rename only Worker paths |
| `infra/workloads/tests/worker-deployment.test.mjs` (`b5ea4ad76d53a3e8ce78f16b5e8b4e939fbad1b3`) | independent Worker probe expectations ~110–128; preserve current role/admission tests until WRK-03 |
| `tools/dev-environments/runtime/compile-watch.mjs` (`e9099282a8bc3ca6102e572c32f73321266722a7`) | worker TERM40s, force5s at constants 32–34 and resolver; no edit to shared supervisor, verify worker-specific unchanged section after API changes |

Inspected main `9d0ef372dd8932da86b7cc40b14de5ba806c38b9`. Config/health and lifecycle selected in [final Worker refinement](../../../../designs/open/worker-pod/FIRST-WORKER.md#3-one-linear-process-lifetime-wrk-01-contract). Before readiness planner verifies complete tracked grep of worker paths/config and consumers (including dev/runtime and tests); keep unrelated API/Web and compiler ownership intact. No new public runtime factory. Actual local census still unobserved.

Assigned root focused gate after serial tasks: `pnpm --filter @offscreen/temporal-runtime build`, `pnpm --filter @offscreen/worker typecheck`, `pnpm --filter @offscreen/worker test`, `node --test infra/workloads/tests/worker-deployment.test.mjs`, `git diff --check` (Helm/render dependencies installed; no live mutation). Format changed files per repo rule. Preserve same-run replacement, interrupted native activity attempt, saturation and graceful drain; `pnpm --filter @offscreen/worker test:native` only under later owner-authorized fixture proof. Old native results not re-proven. No central telemetry or product activation claim. Stop if exact installed SDK/config or ownership diverges; no broad testing or unrelated source rewrites.
