# WORKER-07D | Native Kubernetes worker qualification

**Baseline:** `0be3a9fa17433dbe4de911ecfe58acd551a69e19`

**Platform:** Kind `offscreen-dev`, context `kind-offscreen-dev`, API `127.0.0.1:24443`, dev baseline UID `8ebe5db2-0e32-45e7-b1d6-d2780368cafe`. Kubernetes server `v1.37.0`; Temporal server `1.32.2`, admintools CLI `1.10.0`, `temporal operator cluster health` → `SERVING` after Docker restart recovered prior `CrashLoopBackOff` on history/matching.

**Image:** `offscreen-worker-verify:b85f9e5b5` → `sha256:5add23ee04c22fac0160418148ef9adae798140f5bf63d63976a614468db5df2`, Kind load via `kind-image-loader.mjs dev offscreen-dev-workspace:dev-88-worker <digest>` (both nodes `targetDigest` matched).

**Owned resources (attempt):**

| Kind                 | Identity                                                                           | Disposition                                     |
| -------------------- | ---------------------------------------------------------------------------------- | ----------------------------------------------- |
| Kubernetes namespace | `offscreen-worker-verify-w07d-cd64bec2` UID `c8df92c9-984b-48ed-9bd2-4fe9bc4493d2` | Deleted after scale-to-zero                     |
| Temporal namespace   | `offscreen-agent-poc-w07d-cd64bec2` ID `b7962e96-2cec-4224-9ae1-357583c8c0fc`      | **Retained** (1-day workflow history retention) |
| Task queue           | `offscreen-worker-probe-w07d-cd64bec2`                                             | Ephemeral                                       |
| Kind image alias     | `offscreen-dev-workspace:dev-88-worker`                                            | Retained on cluster                             |

**K1:** `workerProbe` workflow `worker-probe-k1-exec-cd64bec2`, Run ID `01a23bc4-e33d-7a96-b4f5-d1fe2d8a162e` → `pong`; history IDs 5–7 ActivityTaskScheduled/Started/Completed, 11 WorkflowExecutionCompleted. Pod `game-worker-5954767968-4vz48` Ready, restarts 0, `initialized` stderr diagnostic.

**K2:** `workerHoldProbe` `worker-hold-k2g-cd64bec2`, Run ID `01a23bc8-821f-7a54-bf37-3a63a794a38c`. Heartbeat on attempt 1, scale `game-worker` 1→0→1; original Pod `game-worker-5954767968-4vz48` (UID `0588177b-2935-496c-91ea-6dce21cf6378`), replacement `game-worker-5954767968-js2fl` (UID `0a604753-9cb2-4f70-ae10-612214fab8fe`). Events: `Killing` / readiness 503 on original Pod; same Run ID result **1** with single linked `holdProbe` completion on `ActivityTaskStarted.attempt` **1**. Post-replacement `workerProbe` → `pong`.

**Observations:** No metrics-server (pod top unavailable). Approximate Ready after apply ~4s; replacement Ready ~5s after scale-up. No OOM events observed.

**Proof:** `node --test infra/workloads/tests/worker-deployment.test.mjs` PASS (8/8). Disposable `test:native` suite NOT RUN.

**Limitations:** stderr draining/stopped lines not captured after Pod deletion; does not prove node loss, server failover, or production release topology. Temporal matching/history were unhealthy until Docker engine restored.
