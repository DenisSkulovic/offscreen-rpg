# WRK-01 | Source map and proof

| Path | Anchor / role |
| --- | --- |
| `apps/worker/src/roles/temporal-probe/index.ts` (`c7cd9dcad7ed3039895bb42ff81a7bd360169546`) | `startTemporalProbeRole`, existing native options; replace legacy host and duplicate acquisition cleanup with one-shot API |
| `apps/worker/src/bootstrap.ts` (`11a3399440dba2f8f7025084315c25da0534197f`) | `beginShutdown`, `doShutdown`, `startup`, `observeRoleTermination`, `finish`; signal and deadline owner |
| `apps/worker/src/health/server.ts` (`4c3b9d20cab03625e00af8f3c7783bcd1ab580d1`) | `healthCode` GET fixed paths, empty 200/503; bind/close ownership retained |
| `apps/worker/test/temporal-probe.test.mjs`, `test/lifecycle.test.mjs` | native config and fake lifetime; adapt only affected assertions; exact startup/drain failure tests |
| `apps/worker/test/integration/native-process.test.mjs` | child launches dist main, health polling paths and five recovery scenarios |
| `infra/workloads/chart/templates/worker.yaml` (`4cb1255c3c5b8e61cea404eb3f383b810d6483b7`) | `offscreen-app.worker.healthProbes`; shared by release and dev `infra/workloads/chart/templates/_helpers.tpl` at 884; no unrelated old deployment health path change |
| `infra/workloads/tests/worker-deployment.test.mjs`, `tools/dev-environments/src/rendering/dev-slot-app-graph.mjs` | independent render expectations; adjust worker-specific path checks only if actually present |

Before readiness perform scoped grep for worker health path expectations in Tilt/dev/infra/tests and confirm exact affected anchors. Unknown caller returns to planner. No broad substitution `/ready` elsewhere. Dev pod grace 60s, release 45s; preserve 35s outer hard bound and 90s startup. Health server's local responsiveness never depends on broker or telemetry. Native RUNNING not continuous connectivity guarantee. Late-created worker may briefly poll; keep startup unready and retain custody. Node test fixture process remains provider-free. Run root `pnpm --filter @offscreen/temporal-runtime build`, `pnpm --filter @offscreen/worker typecheck`, `pnpm --filter @offscreen/worker test`, `node --test infra/workloads/tests/worker-deployment.test.mjs`, `git diff --check`; chart tests require installed Helm/render dependencies, no live mutation. Native `pnpm --filter @offscreen/worker test:native` owner-authorized later. Historical five scenarios preserved, not re-proven here. No central telemetry claim.
