# WORKER-06A | Native worker process smoke and replacement proof

**Baseline:** `f7685b2272105d27f33b00b0b8e8a81573d2da07`

**Proof:**

- `pnpm --filter @offscreen/temporal-runtime build` PASS
- `pnpm --filter @offscreen/worker typecheck` PASS
- `pnpm --filter @offscreen/worker test` PASS (45 unit tests)
- `pnpm --filter @offscreen/worker test:native` PASS (2 integration scenarios)

**Temporal test server:** Temporal CLI 1.10.1 powering Server **1.32.2** via `TestWorkflowEnvironment.createLocal()` (`@temporalio/testing` 1.24.0).

**Scenario A:** `workerProbe` → `pong`; history contained ActivityTaskCompleted and WorkflowExecutionCompleted; owned child SIGTERM → exit 0, draining/stopped diagnostics on stderr.

**Scenario B:** SIGKILL on first worker; workflow stayed non-terminal on same Run ID while queue was idle; replacement worker completed that Run ID to `pong`; graceful SIGTERM exit 0.

**Limitations (unchanged):** in-flight activity interruption recovery, saturation, Kubernetes deployment, and server failover are outside this proof.
