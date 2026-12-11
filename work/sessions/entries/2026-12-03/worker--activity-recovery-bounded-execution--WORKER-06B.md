# WORKER-06B | Activity recovery, saturation and graceful drain

**Baseline:** `3e37af48678397d63a5b9f6e37126163f6655b7b` (partial native); closed after **WORKER-06B-R1**.

**Temporal test server:** Temporal CLI 1.10.1 / Server **1.32.2** via `TestWorkflowEnvironment.createLocal()` (`@temporalio/testing` 1.24.0).

**Proof:**

- `pnpm --filter @offscreen/temporal-runtime build` PASS
- `pnpm --filter @offscreen/worker typecheck` PASS
- `pnpm --filter @offscreen/worker test` PASS (45 unit)
- `pnpm --filter @offscreen/worker test:native` PASS (6 history regression + 5 process scenarios)

**Scenario C:** attempt-1 heartbeat on pending Activity; SIGKILL; same Run ID; workflow result `2`; linked history `ActivityTaskStarted.attempt = 2`.

**Scenario D:** sampled aggregate saturation 4 STARTED + 2 SCHEDULED; max observed aggregate STARTED 4; six results `1`.

**Scenario E:** drain + `/ready` 503 + exit 0; linked attempt-1 Activity completion in full history before replacement when required; final result `1`.

**Limitations:** sampled aggregate concurrency only; disposable local server; no K8s; no domain recovery; exactly-once external effects unproven.
