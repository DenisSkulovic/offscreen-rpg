# @offscreen/worker

`apps/worker` is the Offscreen RPG **worker application**: a Node composition root and execution host for future background workloads. One application in the repository can back multiple independently configured Kubernetes worker deployments later; this package does not choose roles or workloads yet.

## Current status

The application is **inactive**. It validates process configuration, runs an internal health HTTP server, and handles graceful shutdown. No Temporal connection, queue polling, database, Redis, provider calls, or background task execution runs at startup. Importing application modules does not start a process or acquire resources.

## Build, start, and test

```bash
pnpm --filter @offscreen/worker typecheck
pnpm --filter @offscreen/worker build
pnpm --filter @offscreen/worker test
pnpm --filter @offscreen/worker start
```

Build compiles TypeScript to `dist/`. The production executable is **`dist/main.js`** (`node dist/main.js`).

## Configuration

| Variable | Default | Meaning |
| --- | --- | --- |
| `WORKER_HEALTH_HOST` | `0.0.0.0` | Health server bind address |
| `WORKER_HEALTH_PORT` | `3003` | Health server port (1–65535) |
| `WORKER_ROLE` | `inactive` | Process role; only `inactive` is supported today |
| `WORKER_STARTUP_TIMEOUT_MS` | `90000` | Startup deadline in ms (1000–600000) |
| `WORKER_SHUTDOWN_TIMEOUT_MS` | `35000` | Shutdown deadline in ms (1000–600000) |

`inactive` is the only supported role. The worker does not start Temporal, queues, or other transports until a future role adds that behavior.

Timeout values must be decimal integer strings within the inclusive range. The app-level shutdown budget should fit inside Kubernetes `terminationGracePeriodSeconds`, leaving time for the process to exit after cleanup.

Unrelated environment variables are ignored and do not block startup. Invalid configuration reports field names only; values are never echoed.

## Health endpoints

Native Node `http` server on the configured host and port.

| Route | Semantics |
| --- | --- |
| `GET /startup` | **200** after application bootstrap completes; **503** while starting |
| `GET /live` | **200** while the process is serving and responsive; **503** when not |
| `GET /ready` | Always **503** (no workloads configured) |
| Other paths or methods | **404** |

Responses are empty with `Cache-Control: no-store`.

## Lifecycle

`main.ts` is the executable entry. `bootstrap.ts` owns application-specific startup and shutdown: configuration validation, signal handling (`SIGINT` / `SIGTERM`), health server start/stop, and exit codes. Messaging SDKs and orchestrators own task polling, draining, and acknowledgements when workloads exist.

SIGINT/SIGTERM converge on one idempotent shutdown. Successful drain exits **0**; startup, cleanup, or deadline failure exits nonzero.

## Workloads

No registered consumers, workflows, activities, or queues. Future composition under `roles/`, `consumers/`, or `temporal/` is intentionally absent until there is real work to host.

## Known infrastructure mismatch (not fixed here)

Release and development deployment metadata still reference removed worker entrypoints and dev compilation files. Reconcile infrastructure separately; do not add compatibility shims in this application.

| Area | Expected by infra | Actual application |
| --- | --- | --- |
| Release `Dockerfile.services` worker image | `apps/worker/dist/src/bootstrap/control-main.js`, `executor-main.js`, and `main.js` | `apps/worker/dist/main.js` only |
| Development workload profiles / Tilt | `dist/src/bootstrap/*-main.js` plus `tsconfig.dev.json` | `dist/main.js`; no `tsconfig.dev.json` |
| Development dev-slot image `CMD` | `/app/apps/worker/dist/main.js` | Correct |