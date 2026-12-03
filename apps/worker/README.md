# @offscreen/worker

`apps/worker` is the Offscreen RPG **worker application**: a Node composition root and execution host for background workloads. One application in the repository can back multiple independently configured Kubernetes worker deployments later; role selection is explicit via environment configuration.

## Boundary laws (binding)

A generic, faceless, configurable worker pod. Kubernetes configuration selects the role, the work source(s) (Temporal, later RabbitMQ/Kafka or others, each hosted natively and never flattened into a fake common engine) and which injected logic runs. The worker knows **how to perform work well, not what the work is**: bounded intake (never an unbounded in-memory buffer, no OOM or drowning), native SDK concurrency limits, timeouts, cancellation, failure handling, ordered graceful drain, readiness and operational HTTP only. Workflows, activities and handlers are written in packages and **registered** by explicit composition here; this app never owns business logic, tables, provider calls or idempotency semantics. Refused: universal job/envelope abstractions, custom schedulers/autoscalers/retry engines, dynamic plugin loading, worker registries in PostgreSQL/Redis. Binding laws: [architecture boundaries](../../.agents/rules/architecture-boundaries.md).

## Current status

The default role remains **inactive**: configuration validation, health HTTP, and graceful shutdown only. The **temporal-probe** role hosts one provider-free Temporal Worker on a dedicated task queue for foundation verification. No database, Redis, provider calls, or domain workloads run in either role. Importing application modules does not start a process or acquire resources.

Injected unit tests prove composition and lifecycle without a Temporal server. **Native process verification** uses a separate command and a disposable local server from `@temporalio/testing` (not a shared cluster, Kubernetes deployment, or operator-supplied endpoint).

## Build, start, and test

```bash
pnpm --filter @offscreen/worker typecheck
pnpm --filter @offscreen/worker build
pnpm --filter @offscreen/worker test
pnpm --filter @offscreen/temporal-runtime build && pnpm --filter @offscreen/worker test:native
pnpm --filter @offscreen/worker start
```

`test` remains offline unit coverage (`test/*.test.mjs` only). `test:native` builds `dist/main.js`, starts `TestWorkflowEnvironment.createLocal()` on loopback with an auto-allocated server port and namespace owned by that environment, spawns `node dist/main.js` as `WORKER_ROLE=temporal-probe`, and asserts HTTP `/ready` on an independently allocated health port.

### What `test:native` proves

`test:native` runs offline linked-history regression checks, then five disposable-server process scenarios against `dist/main.js`.

| Scenario | Proof |
| --- | --- |
| A — graceful shutdown | Compiled worker connects, `workerProbe` returns `pong`, workflow history contains activity and workflow completion events, `SIGTERM` exits 0 with draining/stopped diagnostics |
| B — process replacement | `SIGKILL` leaves a started workflow queued; a replacement worker on the same task queue completes the **same Run ID** to `pong` |
| C — interrupted Activity | While `holdProbe` attempt 1 is **STARTED** with a recorded heartbeat, **SIGKILL** kills the worker; a replacement completes the **same Run ID** with result **2**; full history shows a linked `holdProbe` completion on **ActivityTaskStarted.attempt = 2** (native retry discriminator) |
| D — sampled saturation | Six `workerHoldProbe` executions on one worker: a Describe sample observes **four** aggregate pending **STARTED** and **two** **SCHEDULED**, never more than four aggregate **STARTED** while work remains; all six complete with Activity attempt **1** |
| E — graceful Activity drain | **SIGTERM** while attempt 1 is **STARTED** with heartbeat; `/ready` → **503**, exit **0**; **before** any replacement, full history proves attempt **1** `holdProbe` completion via linked schedule/start/complete events; workflow may need a replacement only for the remaining workflow task |

**Verification-only workload `holdProbe`:** ~12s cancellation-aware wait with native heartbeats every 250ms; returns the physical **ActivityTaskStarted** attempt number. Workflow `workerHoldProbe` uses `heartbeatTimeout` 5s, `startToCloseTimeout` 25s, `scheduleToCloseTimeout` 70s, `maximumAttempts` 2. History proof uses **linked** `ActivityTaskScheduled` → `ActivityTaskStarted` → `ActivityTaskCompleted` events; the authoritative retry number is **`ActivityTaskStartedEventAttributes.attempt`**, not the scheduled-event attempt field (often unset).

**Still outside this proof:** exactly-once external side effects, production throughput and sizing, Temporal server failover, Kubernetes deployment behavior, and side-effecting domain workload recovery. Scenario D reports **sampled** aggregate concurrency from sequential Describe polling, not a mathematically instantaneous global bound.

Build compiles TypeScript to `dist/`. The production executable is **`dist/main.js`** (`node dist/main.js`).

## Supported roles and configuration

| Variable | Default | Meaning |
| --- | --- | --- |
| `WORKER_HEALTH_HOST` | `0.0.0.0` | Health server bind address |
| `WORKER_HEALTH_PORT` | `3003` | Health server port (1–65535) |
| `WORKER_ROLE` | `inactive` | `inactive` or `temporal-probe` |
| `WORKER_STARTUP_TIMEOUT_MS` | `90000` | Startup deadline in ms (1000–600000) |
| `WORKER_SHUTDOWN_TIMEOUT_MS` | `35000` | Shutdown deadline in ms (1000–600000) |

### `inactive`

No background transport. Temporal-related environment variables are ignored and not required.

### `temporal-probe`

Requires explicit Temporal settings; there are no implicit endpoint, namespace, or task queue defaults.

| Variable | Validation |
| --- | --- |
| `TEMPORAL_ADDRESS` | Nonempty trimmed string |
| `TEMPORAL_NAMESPACE` | Nonempty trimmed string |
| `TEMPORAL_TASK_QUEUE` | `offscreen-worker-probe` or that prefix plus `-` and an alphanumeric/hyphen suffix; maximum 100 characters |

Timeout values must be decimal integer strings within the inclusive range. The app-level shutdown budget should fit inside Kubernetes `terminationGracePeriodSeconds`, leaving time for the process to exit after cleanup.

Unrelated environment variables are ignored and do not block startup. Invalid configuration reports field names only; values are never echoed.

## temporal-probe composition

- `main.ts` wires `startTemporalProbeRole` explicitly (no role registry or dynamic imports).
- The role calls `Runtime.install({ shutdownSignals: [] })` once when it starts, before the first native connection acquisition. **Application bootstrap remains the only process signal owner.**
- Worker registration uses `openTemporalWorkerHost` from `@offscreen/temporal-runtime` with:
  - `taskQueue`: validated `TEMPORAL_TASK_QUEUE`
  - `workflowsPath`: compiled `workflows.js` beside the role module
  - `activities`: `{ ping, holdProbe }` from `activities.ts` (`holdProbe` is verification-only)
  - `maxConcurrentActivityTaskExecutions`: 4
  - `maxConcurrentWorkflowTaskExecutions`: 4
  - `shutdownGraceTime`: floor of half `WORKER_SHUTDOWN_TIMEOUT_MS`
  - `shutdownForceTime`: floor of 80% of `WORKER_SHUTDOWN_TIMEOUT_MS`
- Workflow `workerProbe` calls activity `ping` (returns `pong`) with `startToCloseTimeout` 5s, `scheduleToCloseTimeout` 15s, `maximumAttempts` 2.
- Workflow `workerHoldProbe` calls `holdProbe` once for native recovery, saturation and drain proofs (not a product workload).

Structured JSON diagnostics on stderr are application-owned and sanitized. Temporal SDK logging is separate and not configured here.

## Health endpoints

Native Node `http` server on the configured host and port.

| Route | Semantics |
| --- | --- |
| `GET /startup` | **200** after application and selected role initialization; **503** while starting |
| `GET /live` | **200** while the process has not finished; **503** when not |
| `GET /ready` | **503** for `inactive`; **200** only while serving, before shutdown intent, and when the native worker reports `RUNNING` for `temporal-probe` |
| Other paths or methods | **404** |

Readiness for `temporal-probe` means the native worker is locally running. It is not proof of continuous server connectivity or successful remote polling.

Responses are empty with `Cache-Control: no-store`.

## Lifecycle

`main.ts` is the executable entry. `bootstrap.ts` owns application-specific startup and shutdown: configuration validation, signal handling (`SIGINT` / `SIGTERM`), health server start/stop, role startup/cleanup, and exit codes.

For `temporal-probe`, bootstrap starts the role after the health server listens, observes role termination throughout operation, and closes the role before the health server on shutdown.

**Startup cancellation limitation:** if shutdown arrives while native `Worker.create` is already pending inside the Temporal host, the host may briefly enter polling when creation completes. Bootstrap still receives the role handle and can close it without entering serving state. Cancellation is not atomic across native Worker creation.

SIGINT/SIGTERM converge on one idempotent shutdown. Successful drain exits **0**; startup, cleanup, role failure, or deadline failure exits nonzero.

## Release image

The release worker target in `infra/images/release/Dockerfile.services` runs `CMD ["node", "apps/worker/dist/main.js"]` as user `node`, binds health on `0.0.0.0:3003`, and does not set `WORKER_ROLE`, so the process stays **inactive** until a deployment supplies configuration. Isolated verification built `offscreen-worker-verify:b85f9e5b5` (`sha256:5add23ee04c22fac0160418148ef9adae798140f5bf63d63976a614468db5df2`, 946MB): `GET /startup` 200, `GET /live` 200, `GET /ready` 503; SIGTERM exit 0 with draining/stopped diagnostics in container smoke (WORKER-07A). Kubernetes native execution is proven separately below (WORKER-07D).

## Canonical Kubernetes Deployment (transitional)

`infra/workloads/chart/templates/worker.yaml` defines the standalone **`game-worker`** Deployment for the current worker application. It renders only when the workload chart section is the singular **`worker`** (not legacy **`workers`**) and `mode` is **`release`**.

Explicit overlay object **`workerDeployment`** (no profile defaults) supplies:

- `namespace` — target namespace (reserved system namespaces rejected)
- `image` — full worker image reference (`imagePullPolicy: Never`)
- `role` — currently only `temporal-probe`
- `temporalAddress`, `temporalNamespace`, `temporalTaskQueue` — Temporal client settings

The container uses the image **`CMD`** (`node apps/worker/dist/main.js`) with no command override. Eight plain `value` environment variables set role, health bind (`0.0.0.0:3003`), startup/shutdown timeouts (`90000` / `35000` ms), and Temporal settings. No `envFrom`, secrets, database credentials, or provider configuration.

| Probe | Path | Port | period | timeout | failureThreshold |
| --- | --- | --- | --- | --- | --- |
| startup | `/startup` | `health` (3003) | 5 | 2 | 24 |
| readiness | `/ready` | `health` | 2 | 1 | 2 |
| liveness | `/live` | `health` | 10 | 2 | 3 |

Resources: requests `100m` CPU and `256Mi` memory; memory limit `768Mi` (provisional qualification sizing, no CPU limit). Pod `terminationGracePeriodSeconds` is **45**; `WORKER_SHUTDOWN_TIMEOUT_MS` is **35000**, leaving headroom inside the Kubernetes grace window. No preStop hook — the application owns SIGTERM handling.

Security: non-root UID/GID **1000**, `seccompProfile: RuntimeDefault`, `allowPrivilegeEscalation: false`, drop all capabilities; no host network, host PID, privileged mode, volumes, or sidecars.

There is **no** Service, Ingress, or credential objects for this transitional render.

### Native Kubernetes execution proof (WORKER-07D)

**Scope:** `kind-offscreen-dev` / cluster `offscreen-dev`, Temporal frontend `temporal-frontend.offscreen-dev-temporal.svc.cluster.local:7233`, isolated qualification namespace and task queue only. No dev slots, release stack, or retired worker Deployments were touched.

**Versions observed:** Kubernetes server `v1.37.0` (client `v1.37.2`); Temporal server `1.32.2` (admintools CLI `1.10.0`), cluster health `SERVING`.

**Image:** Reused WORKER-07A artifact `offscreen-worker-verify:b85f9e5b5` at `sha256:5add23ee04c22fac0160418148ef9adae798140f5bf63d63976a614468db5df2`. Distributed into Kind with the dev profile loader as `offscreen-dev-workspace:dev-88-worker` (content-identical; not an agent-worker artifact tag).

**K1:** One `game-worker` Pod Ready with `initialized` diagnostic; `workerProbe` → `pong` with `ActivityTaskCompleted` and `WorkflowExecutionCompleted` in history.

**K2:** While `workerHoldProbe` attempt **1** was `PENDING_ACTIVITY_STATE_STARTED` with recorded heartbeat, the owned Deployment scaled to zero; Kubernetes emitted normal **Killing** and readiness **503** during termination; the original Run ID completed with result **1** and attempt-1 `holdProbe` completion in history after scale-up to a new Pod; replacement `workerProbe` → `pong`.

**Outside this proof:** metrics-backed memory sampling (metrics-server absent), hard node failure, Temporal server failover, arbitrary business side-effect recovery, and production release activation.

### Release worker retirement (WORKER-07C1)

Legacy release provisioning for `game-control`, `game-executor`, and `game-relay` is **removed** from Helm release renders, `install.sh`, and `rollout.mjs`. Ordinary implicit full release install and explicit `OFFSCREEN_RELEASE_IMAGES` worker selection **refuse** before cluster observation or mutation. Explicit **`section: worker`** qualification (canonical `game-worker` Deployment) remains available for bounded proof. Default release activation of a product worker is intentionally unavailable until a separate topology reconciliation Change. Previously created cluster resources are **not** deleted by this Change; cleanup allowlists in `owned-app-resources.json` still recognize the old identities.

### Development worker retirement (WORKER-07C2)

Legacy development provisioning for `game-control`, `game-executor`, and `game-relay` is **removed** from Helm development renders, `development.yaml`, and active Tilt registration. Ordinary development rendering now emits **game-web**, **game-api**, and **game-worker** (two ClusterIP Services; no worker Service/Ingress). Development **game-worker** is a **temporal-probe** (`TEMPORAL_TASK_QUEUE=offscreen-worker-probe`) with credential-free env, HTTP health on port **3003**, and `compile-watch.mjs worker dist/main.js` under `/app/apps/worker`. **DEV-03 (source):** `runDevTiltLaunch` and the root `Tiltfile` no longer hard-refuse startup; readiness and park scale treat **game-worker** as an ordinary active role while **game-authority** and the retired worker Deployments remain historical recovery identities only. Live host acceptance of `pnpm dev` is separate from this source restoration. **DEV-04 (2026-12-03):** park release now waits for worker Pod termination (ordinary slot quiescence barrier); `dev:status` requires Kubernetes readiness plus compilation `runtimeReady`. Live sync/probe proofs on this host **NOT RUN** (migration gate on fresh `dev-4`). **Reservation, attachment, status, stop, and historical recovery** still recognize prior owned identities including **game-authority** and the retired worker Deployments. Explicit **`section: worker`** release qualification is unchanged. No live resources were modified by this Change.
